
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ============ ENUMS ============
CREATE TYPE public.app_role AS ENUM ('admin','manager','front_desk','read_only');
CREATE TYPE public.booking_status AS ENUM ('pending','confirmed','checked_in','checked_out','cancelled','no_show','expired');
CREATE TYPE public.payment_status AS ENUM ('pending','paid','failed','cancelled','refunded','partially_refunded');
CREATE TYPE public.booking_source AS ENUM ('website','walk_in','phone','whatsapp','email','travel_agent','booking_platform','admin','other');
CREATE TYPE public.room_status AS ENUM ('available','occupied','blocked','inactive');
CREATE TYPE public.block_reason AS ENUM ('maintenance','private_use','renovation','management_block','other');
CREATE TYPE public.block_status AS ENUM ('active','released');
CREATE TYPE public.sync_status AS ENUM ('not_synced','pending','synced','failed');

-- ============ SHARED TRIGGER ============
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at = now(); RETURN NEW; END; $$;

-- ============ PROPERTIES ============
CREATE TABLE public.properties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  address text,
  phone text,
  email text,
  currency text NOT NULL DEFAULT 'USD',
  timezone text NOT NULL DEFAULT 'Africa/Kampala',
  check_in_time time NOT NULL DEFAULT '14:00',
  check_out_time time NOT NULL DEFAULT '10:00',
  tax_percent numeric(5,2) NOT NULL DEFAULT 0 CHECK (tax_percent >= 0 AND tax_percent <= 100),
  booking_policy text,
  cancellation_policy text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER properties_updated BEFORE UPDATE ON public.properties FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ PROFILES & ROLES ============
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  email text,
  full_name text,
  phone text,
  active boolean NOT NULL DEFAULT true,
  last_active_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER profiles_updated BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
CREATE INDEX idx_user_roles_user ON public.user_roles(user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$$;

CREATE OR REPLACE FUNCTION public.is_staff(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.profiles p ON p.id = ur.user_id
                 WHERE ur.user_id = _user_id AND p.active);
$$;

CREATE OR REPLACE FUNCTION public.can_manage(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.has_role(_user_id,'admin') OR public.has_role(_user_id,'manager') OR public.has_role(_user_id,'front_desk');
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END; $$;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============ ROOM TYPES & ROOMS ============
CREATE TABLE public.room_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  capacity integer NOT NULL CHECK (capacity > 0),
  bed_configuration text,
  amenities text[] NOT NULL DEFAULT '{}',
  base_price numeric(12,2) NOT NULL CHECK (base_price >= 0),
  currency text NOT NULL DEFAULT 'USD',
  image_url text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, name)
);
CREATE TRIGGER room_types_updated BEFORE UPDATE ON public.room_types FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE public.rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  room_number text NOT NULL,
  room_name text,
  room_type_id uuid NOT NULL REFERENCES public.room_types(id) ON DELETE RESTRICT,
  capacity_override integer CHECK (capacity_override IS NULL OR capacity_override > 0),
  price_override numeric(12,2) CHECK (price_override IS NULL OR price_override >= 0),
  status public.room_status NOT NULL DEFAULT 'available',
  description text,
  image_url text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (property_id, room_number)
);
CREATE INDEX idx_rooms_type ON public.rooms(room_type_id);
CREATE TRIGGER rooms_updated BEFORE UPDATE ON public.rooms FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ GUESTS ============
CREATE TABLE public.guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name text NOT NULL,
  last_name text NOT NULL,
  email text,
  phone text,
  country text,
  identification_type text,
  identification_number text,
  notes text,
  is_demo boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_guests_email ON public.guests(lower(email)) WHERE email IS NOT NULL;
CREATE INDEX idx_guests_name ON public.guests(lower(last_name), lower(first_name));
CREATE TRIGGER guests_updated BEFORE UPDATE ON public.guests FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ BOOKINGS ============
CREATE SEQUENCE public.booking_reference_seq;

CREATE TABLE public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id uuid NOT NULL REFERENCES public.properties(id) ON DELETE RESTRICT,
  booking_reference text NOT NULL UNIQUE,
  guest_id uuid NOT NULL REFERENCES public.guests(id) ON DELETE RESTRICT,
  check_in date NOT NULL,
  check_out date NOT NULL,
  number_of_guests integer NOT NULL CHECK (number_of_guests > 0),
  number_of_adults integer NOT NULL DEFAULT 1 CHECK (number_of_adults > 0),
  number_of_children integer NOT NULL DEFAULT 0 CHECK (number_of_children >= 0),
  status public.booking_status NOT NULL DEFAULT 'pending',
  payment_status public.payment_status NOT NULL DEFAULT 'pending',
  source public.booking_source NOT NULL DEFAULT 'website',
  subtotal numeric(12,2) NOT NULL DEFAULT 0 CHECK (subtotal >= 0),
  tax_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (tax_amount >= 0),
  discount_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
  total_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  currency text NOT NULL DEFAULT 'USD',
  special_requests text,
  notes text,
  external_event_id text,
  sync_status public.sync_status NOT NULL DEFAULT 'not_synced',
  last_synced_at timestamptz,
  is_demo boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancellation_reason text,
  CHECK (check_out > check_in),
  CHECK (number_of_guests = number_of_adults + number_of_children)
);
CREATE INDEX idx_bookings_dates ON public.bookings(check_in, check_out);
CREATE INDEX idx_bookings_status ON public.bookings(status);
CREATE INDEX idx_bookings_guest ON public.bookings(guest_id);
CREATE INDEX idx_bookings_event ON public.bookings(external_event_id);
CREATE TRIGGER bookings_updated BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE OR REPLACE FUNCTION public.assign_booking_reference()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.booking_reference IS NULL OR NEW.booking_reference = '' THEN
    NEW.booking_reference := 'LAC-' || to_char(now(),'YYYY') || '-' ||
      lpad(nextval('public.booking_reference_seq')::text, 5, '0');
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER bookings_reference BEFORE INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.assign_booking_reference();

-- ============ BOOKING ROOMS (double-booking guard lives here) ============
CREATE TABLE public.booking_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE RESTRICT,
  check_in date NOT NULL,
  check_out date NOT NULL,
  price_per_night numeric(12,2) NOT NULL CHECK (price_per_night >= 0),
  number_of_nights integer NOT NULL CHECK (number_of_nights > 0),
  subtotal numeric(12,2) NOT NULL CHECK (subtotal >= 0),
  currency text NOT NULL DEFAULT 'USD',
  blocks_inventory boolean NOT NULL DEFAULT true,
  stay daterange GENERATED ALWAYS AS (daterange(check_in, check_out, '[)')) STORED,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (check_out > check_in),
  CONSTRAINT booking_rooms_no_overlap EXCLUDE USING gist (
    room_id WITH =, stay WITH &&
  ) WHERE (blocks_inventory)
);
CREATE INDEX idx_booking_rooms_booking ON public.booking_rooms(booking_id);
CREATE INDEX idx_booking_rooms_room ON public.booking_rooms(room_id);
CREATE INDEX idx_booking_rooms_stay ON public.booking_rooms USING gist (stay);

-- keep inventory flag in sync with booking status
CREATE OR REPLACE FUNCTION public.sync_booking_room_inventory()
RETURNS TRIGGER LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    UPDATE public.booking_rooms
       SET blocks_inventory = (NEW.status IN ('pending','confirmed','checked_in','checked_out'))
     WHERE booking_id = NEW.id;
  END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER bookings_sync_inventory AFTER UPDATE ON public.bookings
FOR EACH ROW EXECUTE FUNCTION public.sync_booking_room_inventory();

-- ============ ROOM BLOCKS ============
CREATE TABLE public.room_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.rooms(id) ON DELETE CASCADE,
  start_date date NOT NULL,
  end_date date NOT NULL,
  reason public.block_reason NOT NULL DEFAULT 'maintenance',
  notes text,
  status public.block_status NOT NULL DEFAULT 'active',
  span daterange GENERATED ALWAYS AS (daterange(start_date, end_date, '[)')) STORED,
  is_demo boolean NOT NULL DEFAULT false,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date),
  CONSTRAINT room_blocks_no_overlap EXCLUDE USING gist (
    room_id WITH =, span WITH &&
  ) WHERE (status = 'active')
);
CREATE INDEX idx_room_blocks_room ON public.room_blocks(room_id);
CREATE INDEX idx_room_blocks_span ON public.room_blocks USING gist (span);
CREATE TRIGGER room_blocks_updated BEFORE UPDATE ON public.room_blocks FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ PAYMENTS ============
CREATE TABLE public.payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  provider text NOT NULL DEFAULT 'manual',
  provider_reference text,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'USD',
  status public.payment_status NOT NULL DEFAULT 'pending',
  payment_method text,
  paid_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}',
  is_demo boolean NOT NULL DEFAULT false,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_payments_booking ON public.payments(booking_id);
CREATE UNIQUE INDEX idx_payments_provider_ref ON public.payments(provider, provider_reference) WHERE provider_reference IS NOT NULL;
CREATE TRIGGER payments_updated BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ AUDIT LOGS ============
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid,
  actor_label text,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_audit_entity ON public.audit_logs(entity_type, entity_id);
CREATE INDEX idx_audit_created ON public.audit_logs(created_at DESC);

-- ============ SETTINGS ============
CREATE TABLE public.settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER settings_updated BEFORE UPDATE ON public.settings FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============ IDEMPOTENCY ============
CREATE TABLE public.booking_idempotency (
  key text PRIMARY KEY,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============ GRANTS ============
GRANT SELECT ON public.properties TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.properties TO authenticated;
GRANT SELECT ON public.room_types TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.room_types TO authenticated;
GRANT SELECT ON public.rooms TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.rooms TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.guests TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.bookings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.booking_rooms TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.room_blocks TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.payments TO authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.settings TO authenticated;
GRANT SELECT, UPDATE ON public.profiles TO authenticated;
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.properties, public.room_types, public.rooms, public.guests, public.bookings,
  public.booking_rooms, public.room_blocks, public.payments, public.audit_logs, public.settings,
  public.profiles, public.user_roles, public.booking_idempotency TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.booking_reference_seq TO authenticated, service_role;

-- ============ RLS ============
ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_idempotency ENABLE ROW LEVEL SECURITY;

-- public read of active inventory only
CREATE POLICY "Active properties are public" ON public.properties FOR SELECT TO anon, authenticated USING (active);
CREATE POLICY "Managers manage properties" ON public.properties FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'manager'))
  WITH CHECK (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'manager'));

CREATE POLICY "Active room types are public" ON public.room_types FOR SELECT TO anon, authenticated USING (active);
CREATE POLICY "Staff read all room types" ON public.room_types FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Managers manage room types" ON public.room_types FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'manager'))
  WITH CHECK (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'manager'));

CREATE POLICY "Active rooms are public" ON public.rooms FOR SELECT TO anon, authenticated USING (active);
CREATE POLICY "Staff read all rooms" ON public.rooms FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Managers manage rooms" ON public.rooms FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'manager'))
  WITH CHECK (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'manager'));

CREATE POLICY "Staff read guests" ON public.guests FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Staff manage guests" ON public.guests FOR ALL TO authenticated
  USING (public.can_manage(auth.uid())) WITH CHECK (public.can_manage(auth.uid()));

CREATE POLICY "Staff read bookings" ON public.bookings FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Staff manage bookings" ON public.bookings FOR ALL TO authenticated
  USING (public.can_manage(auth.uid())) WITH CHECK (public.can_manage(auth.uid()));

CREATE POLICY "Staff read booking rooms" ON public.booking_rooms FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Staff manage booking rooms" ON public.booking_rooms FOR ALL TO authenticated
  USING (public.can_manage(auth.uid())) WITH CHECK (public.can_manage(auth.uid()));

CREATE POLICY "Staff read blocks" ON public.room_blocks FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Managers manage blocks" ON public.room_blocks FOR ALL TO authenticated
  USING (public.can_manage(auth.uid())) WITH CHECK (public.can_manage(auth.uid()));

CREATE POLICY "Staff read payments" ON public.payments FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Managers manage payments" ON public.payments FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'manager') OR public.has_role(auth.uid(),'front_desk'))
  WITH CHECK (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'manager') OR public.has_role(auth.uid(),'front_desk'));

CREATE POLICY "Managers read audit logs" ON public.audit_logs FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'manager'));

CREATE POLICY "Staff read settings" ON public.settings FOR SELECT TO authenticated USING (public.is_staff(auth.uid()));
CREATE POLICY "Admins manage settings" ON public.settings FOR ALL TO authenticated
  USING (public.has_role(auth.uid(),'admin')) WITH CHECK (public.has_role(auth.uid(),'admin'));

CREATE POLICY "Users read own profile" ON public.profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR public.is_staff(auth.uid()));
CREATE POLICY "Users update own profile" ON public.profiles FOR UPDATE TO authenticated
  USING (id = auth.uid()) WITH CHECK (id = auth.uid());

CREATE POLICY "Users read own roles" ON public.user_roles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'manager'));

-- ============ DEMO / SEED DATA ============
INSERT INTO public.properties (id, name, slug, address, phone, email, currency, timezone, tax_percent, booking_policy, cancellation_policy)
VALUES ('11111111-1111-1111-1111-111111111111','Lacam Lodge','lacam-lodge','Lacam Lodge, Uganda','+256 000 000 000','reservations@lacamlodge.com','USD','Africa/Kampala',18,
  'Check-in from 14:00. Check-out by 10:00.','Free cancellation up to 48 hours before arrival.');

INSERT INTO public.settings (key, value) VALUES
  ('general', jsonb_build_object('property_id','11111111-1111-1111-1111-111111111111','currency','USD','demo_data',true)),
  ('notifications', jsonb_build_object('email',true,'whatsapp',false,'sms',false)),
  ('calendar', jsonb_build_object('google_enabled',false));

INSERT INTO public.room_types (id, property_id, name, description, capacity, bed_configuration, amenities, base_price, currency) VALUES
  ('22222222-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','Standard','Comfortable en-suite room with garden views.',2,'1 Queen bed',ARRAY['En-suite bathroom','Free Wi-Fi','Mosquito net','Veranda'],85.00,'USD'),
  ('22222222-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','Deluxe','Spacious room with private balcony and lounge seating.',2,'1 King bed',ARRAY['En-suite bathroom','Free Wi-Fi','Balcony','Mini bar','Air conditioning'],130.00,'USD'),
  ('22222222-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111','Family','Two-room suite ideal for families travelling together.',4,'1 King bed + 2 Singles',ARRAY['En-suite bathroom','Free Wi-Fi','Family lounge','Veranda'],180.00,'USD'),
  ('22222222-0000-0000-0000-000000000004','11111111-1111-1111-1111-111111111111','Executive','Premium suite with panoramic views and workspace.',2,'1 King bed',ARRAY['En-suite bathroom','Free Wi-Fi','Workspace','Air conditioning','Lounge access'],220.00,'USD');

INSERT INTO public.rooms (id, property_id, room_number, room_name, room_type_id, description) VALUES
  ('33333333-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111111','01','Acacia','22222222-0000-0000-0000-000000000001','Ground floor standard room facing the garden.'),
  ('33333333-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111111','02','Baobab','22222222-0000-0000-0000-000000000001','Ground floor standard room with veranda.'),
  ('33333333-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111111','03','Cedar','22222222-0000-0000-0000-000000000001','Quiet standard room at the end of the wing.'),
  ('33333333-0000-0000-0000-000000000004','11111111-1111-1111-1111-111111111111','04','Dhow','22222222-0000-0000-0000-000000000002','Deluxe room with private balcony.'),
  ('33333333-0000-0000-0000-000000000005','11111111-1111-1111-1111-111111111111','05','Egret','22222222-0000-0000-0000-000000000002','Deluxe room overlooking the pool.'),
  ('33333333-0000-0000-0000-000000000006','11111111-1111-1111-1111-111111111111','06','Fig Tree','22222222-0000-0000-0000-000000000003','Family suite with connecting rooms.'),
  ('33333333-0000-0000-0000-000000000007','11111111-1111-1111-1111-111111111111','07','Giraffe','22222222-0000-0000-0000-000000000003','Family suite near the play area.'),
  ('33333333-0000-0000-0000-000000000008','11111111-1111-1111-1111-111111111111','08','Horizon','22222222-0000-0000-0000-000000000004','Executive suite with panoramic views.');

INSERT INTO public.guests (id, first_name, last_name, email, phone, country, is_demo, notes) VALUES
  ('44444444-0000-0000-0000-000000000001','John','Smith','john.smith@example.com','+44 700 000001','United Kingdom',true,'DEMO DATA'),
  ('44444444-0000-0000-0000-000000000002','Mary','Achieng','mary.achieng@example.com','+254 700 000002','Kenya',true,'DEMO DATA'),
  ('44444444-0000-0000-0000-000000000003','David','Okello','david.okello@example.com','+256 700 000003','Uganda',true,'DEMO DATA');
