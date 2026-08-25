-- ============ MEAL PLANS + RATES ============
DO $$ BEGIN
  CREATE TYPE public.meal_plan AS ENUM ('bed_only','bed_breakfast');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS public.room_type_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_type_id uuid NOT NULL REFERENCES public.room_types(id) ON DELETE CASCADE,
  occupancy integer NOT NULL CHECK (occupancy >= 1),
  meal_plan public.meal_plan NOT NULL,
  price numeric(12,2) NOT NULL CHECK (price >= 0),
  currency text NOT NULL DEFAULT 'USD',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (room_type_id, occupancy, meal_plan)
);

GRANT SELECT ON public.room_type_rates TO anon, authenticated;
GRANT ALL ON public.room_type_rates TO service_role;
ALTER TABLE public.room_type_rates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Rates are public" ON public.room_type_rates;
CREATE POLICY "Rates are public" ON public.room_type_rates
  FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS "Managers manage rates" ON public.room_type_rates;
CREATE POLICY "Managers manage rates" ON public.room_type_rates
  FOR ALL TO authenticated
  USING (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'manager'))
  WITH CHECK (has_role(auth.uid(),'admin') OR has_role(auth.uid(),'manager'));

DROP TRIGGER IF EXISTS update_room_type_rates_updated_at ON public.room_type_rates;
CREATE TRIGGER update_room_type_rates_updated_at
  BEFORE UPDATE ON public.room_type_rates
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- rate lookup: exact occupancy, else nearest lower, else lowest defined
CREATE OR REPLACE FUNCTION public.room_rate(p_room_type uuid, p_occupancy integer, p_meal public.meal_plan)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(
    (SELECT price FROM public.room_type_rates
      WHERE room_type_id = p_room_type AND meal_plan = p_meal AND occupancy <= GREATEST(p_occupancy,1)
      ORDER BY occupancy DESC LIMIT 1),
    (SELECT price FROM public.room_type_rates
      WHERE room_type_id = p_room_type AND meal_plan = p_meal
      ORDER BY occupancy ASC LIMIT 1),
    (SELECT base_price FROM public.room_types WHERE id = p_room_type)
  );
$$;
GRANT EXECUTE ON FUNCTION public.room_rate(uuid,integer,public.meal_plan) TO anon, authenticated;

-- ============ CLEAR DEMO INVENTORY ============
DELETE FROM public.payments;
DELETE FROM public.booking_idempotency;
DELETE FROM public.booking_rooms;
DELETE FROM public.bookings;
DELETE FROM public.room_blocks;
DELETE FROM public.guests;
DELETE FROM public.rooms;
DELETE FROM public.room_types;

-- ============ REAL PROPERTY + INVENTORY ============
UPDATE public.properties SET
  name = 'Lacam Lodge',
  address = 'Sipi Falls, Kapchorwa, Uganda',
  currency = 'USD',
  tax_percent = 0,
  booking_policy = 'Rates are per room per night and include the local hotel tax payable to Sipi Town Council by Lacam Lodge.',
  cancellation_policy = COALESCE(cancellation_policy, 'Please contact the lodge to change or cancel a reservation.')
WHERE active;

WITH prop AS (SELECT id FROM public.properties WHERE active ORDER BY created_at LIMIT 1),
ins AS (
  INSERT INTO public.room_types (property_id, name, description, capacity, bed_configuration, amenities, base_price, currency)
  SELECT prop.id, t.name, t.description, t.capacity, t.beds, t.amenities, t.base_price, 'USD'
  FROM prop, (VALUES
    ('Waterfall Cottage',
     'Private cottage perched above Sipi Falls, ideal for couples or friends (1-3 people). Ensuite bathroom with hot shower and wifi.',
     3, '1 double bed and 1 single bed',
     ARRAY['Ensuite bathroom','Hot shower','Outside terrace','Wifi','Waterfall view'], 100),
    ('Family Cottage',
     'Spacious cottage for families and groups (1-4 people), with a private terrace, ensuite bathroom, hot shower and wifi.',
     4, '1 double bed and 1 large bunk bed',
     ARRAY['Ensuite bathroom','Hot shower','Private terrace','Wifi'], 120),
    ('Hippos Room',
     'Affordable dorm-style room for backpackers and campers (1-2 people). Shared access to hot shower and bathroom, not self contained.',
     2, '1 double bed and 1 bunk bed',
     ARRAY['Shared bathroom','Hot shower','Wifi'], 60)
  ) AS t(name, description, capacity, beds, amenities, base_price)
  RETURNING id, name
)
INSERT INTO public.rooms (property_id, room_number, room_name, room_type_id, description)
SELECT prop.id, r.number, r.rname, ins.id, r.descr
FROM prop, (VALUES
  ('01','Rhino Cottage','Waterfall Cottage','The most accessible cottage, with the fewest stairs to reach it.'),
  ('02','Lions Cottage','Waterfall Cottage',NULL),
  ('03','Leopard Cottage','Waterfall Cottage',NULL),
  ('04','Family Cottage','Family Cottage',NULL),
  ('05','Hippos 1','Hippos Room',NULL),
  ('06','Hippos 2','Hippos Room',NULL),
  ('07','Hippos 3','Hippos Room',NULL)
) AS r(number, rname, tname, descr)
JOIN ins ON ins.name = r.tname;

INSERT INTO public.room_type_rates (room_type_id, occupancy, meal_plan, price, currency)
SELECT rt.id, v.occupancy, v.meal::public.meal_plan, v.price, 'USD'
FROM public.room_types rt
JOIN (VALUES
  ('Waterfall Cottage',1,'bed_only',50),('Waterfall Cottage',1,'bed_breakfast',60),
  ('Waterfall Cottage',2,'bed_only',80),('Waterfall Cottage',2,'bed_breakfast',100),
  ('Waterfall Cottage',3,'bed_only',110),('Waterfall Cottage',3,'bed_breakfast',140),
  ('Family Cottage',1,'bed_only',70),('Family Cottage',1,'bed_breakfast',80),
  ('Family Cottage',2,'bed_only',100),('Family Cottage',2,'bed_breakfast',120),
  ('Family Cottage',3,'bed_only',120),('Family Cottage',3,'bed_breakfast',150),
  ('Family Cottage',4,'bed_only',140),('Family Cottage',4,'bed_breakfast',180),
  ('Hippos Room',1,'bed_only',25),('Hippos Room',1,'bed_breakfast',35),
  ('Hippos Room',2,'bed_only',40),('Hippos Room',2,'bed_breakfast',60)
) AS v(tname, occupancy, meal, price) ON v.tname = rt.name;

-- ============ AVAILABILITY WITH RATE-BASED PRICING ============
DROP FUNCTION IF EXISTS public.search_availability(date,date,integer);
CREATE OR REPLACE FUNCTION public.search_availability(
  p_check_in date, p_check_out date, p_guests integer DEFAULT 1,
  p_meal_plan text DEFAULT 'bed_breakfast'
)
RETURNS TABLE (
  room_id uuid, room_number text, room_name text, room_type_id uuid, room_type text,
  description text, image_url text, amenities text[], bed_configuration text,
  capacity integer, price_per_night numeric, nights integer, total_price numeric,
  currency text, is_available boolean, unavailable_reason text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH req AS (
    SELECT daterange(p_check_in, p_check_out, '[)') AS span,
           GREATEST((p_check_out - p_check_in), 0) AS nights,
           COALESCE(NULLIF(p_meal_plan,''),'bed_breakfast')::public.meal_plan AS meal
  )
  SELECT r.id, r.room_number, r.room_name, rt.id, rt.name,
         COALESCE(r.description, rt.description), COALESCE(r.image_url, rt.image_url),
         rt.amenities, rt.bed_configuration,
         COALESCE(r.capacity_override, rt.capacity),
         rate.nightly,
         req.nights::integer,
         ROUND(rate.nightly * req.nights, 2),
         rt.currency,
         (NOT booked.taken AND NOT blocked.taken AND r.status <> 'inactive'
          AND COALESCE(r.capacity_override, rt.capacity) >= GREATEST(p_guests,1)),
         CASE
           WHEN booked.taken THEN 'booked'
           WHEN blocked.taken THEN 'blocked'
           WHEN r.status = 'inactive' THEN 'inactive'
           WHEN COALESCE(r.capacity_override, rt.capacity) < GREATEST(p_guests,1) THEN 'capacity'
           ELSE NULL
         END
  FROM public.rooms r
  JOIN public.room_types rt ON rt.id = r.room_type_id
  CROSS JOIN req
  LEFT JOIN LATERAL (
    SELECT COALESCE(r.price_override, public.room_rate(
      rt.id,
      LEAST(GREATEST(p_guests,1), COALESCE(r.capacity_override, rt.capacity)),
      req.meal)) AS nightly
  ) rate ON true
  LEFT JOIN LATERAL (
    SELECT EXISTS (
      SELECT 1 FROM public.booking_rooms br
      WHERE br.room_id = r.id AND br.blocks_inventory AND br.stay && req.span
    ) AS taken
  ) booked ON true
  LEFT JOIN LATERAL (
    SELECT EXISTS (
      SELECT 1 FROM public.room_blocks rb
      WHERE rb.room_id = r.id AND rb.status = 'active' AND rb.span && req.span
    ) AS taken
  ) blocked ON true
  WHERE r.active AND rt.active AND p_check_out > p_check_in
  ORDER BY r.room_number;
$$;
GRANT EXECUTE ON FUNCTION public.search_availability(date,date,integer,text) TO anon, authenticated;

-- ============ BOOKING WITH OCCUPANCY PRICING ============
CREATE OR REPLACE FUNCTION public.create_booking(payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_check_in date := (payload->>'check_in')::date;
  v_check_out date := (payload->>'check_out')::date;
  v_adults int := COALESCE((payload->>'adults')::int, 1);
  v_children int := COALESCE((payload->>'children')::int, 0);
  v_rooms uuid[] := ARRAY(SELECT jsonb_array_elements_text(payload->'room_ids')::uuid);
  v_source public.booking_source := COALESCE((payload->>'source')::public.booking_source, 'website');
  v_status public.booking_status := COALESCE((payload->>'status')::public.booking_status, 'pending');
  v_meal public.meal_plan := COALESCE(NULLIF(payload->>'meal_plan','')::public.meal_plan, 'bed_breakfast');
  v_key text := NULLIF(payload->>'idempotency_key','');
  v_guest jsonb := payload->'guest';
  v_property uuid;
  v_tax numeric(5,2);
  v_currency text;
  v_nights int;
  v_guest_id uuid;
  v_booking_id uuid;
  v_reference text;
  v_subtotal numeric(12,2) := 0;
  v_tax_amount numeric(12,2);
  v_existing uuid;
  v_existing_result jsonb;
  v_room record;
  v_capacity int := 0;
  v_pax int;
  v_remaining int;
  v_occ int;
  v_price numeric(12,2);
  v_prices jsonb := '{}'::jsonb;
BEGIN
  IF v_check_in IS NULL OR v_check_out IS NULL THEN RAISE EXCEPTION 'INVALID_DATES'; END IF;
  IF v_check_out <= v_check_in THEN RAISE EXCEPTION 'INVALID_DATES'; END IF;
  IF v_check_in < CURRENT_DATE THEN RAISE EXCEPTION 'PAST_DATES'; END IF;
  IF v_adults < 1 OR v_children < 0 THEN RAISE EXCEPTION 'INVALID_GUESTS'; END IF;
  IF array_length(v_rooms,1) IS NULL THEN RAISE EXCEPTION 'NO_ROOMS_SELECTED'; END IF;
  IF v_guest IS NULL OR COALESCE(v_guest->>'first_name','') = '' OR COALESCE(v_guest->>'last_name','') = '' THEN
    RAISE EXCEPTION 'INVALID_GUEST';
  END IF;

  IF v_key IS NOT NULL THEN
    SELECT booking_id INTO v_existing FROM public.booking_idempotency WHERE key = v_key;
    IF v_existing IS NOT NULL THEN
      SELECT jsonb_build_object('booking_id', b.id, 'booking_reference', b.booking_reference,
             'status', b.status, 'total_amount', b.total_amount, 'currency', b.currency, 'idempotent_replay', true)
        INTO v_existing_result FROM public.bookings b WHERE b.id = v_existing;
      RETURN v_existing_result;
    END IF;
  END IF;

  v_nights := v_check_out - v_check_in;
  v_pax := v_adults + v_children;
  v_remaining := v_pax;

  PERFORM 1 FROM public.rooms WHERE id = ANY(v_rooms) ORDER BY id FOR UPDATE;

  SELECT p.id, p.tax_percent, p.currency INTO v_property, v_tax, v_currency
  FROM public.properties p WHERE p.active ORDER BY p.created_at LIMIT 1;

  FOR v_room IN
    SELECT r.id, r.active, r.status, r.price_override, rt.id AS type_id,
           COALESCE(r.capacity_override, rt.capacity) AS capacity
    FROM public.rooms r JOIN public.room_types rt ON rt.id = r.room_type_id
    WHERE r.id = ANY(v_rooms)
    ORDER BY r.room_number
  LOOP
    IF NOT v_room.active OR v_room.status = 'inactive' THEN RAISE EXCEPTION 'ROOM_INACTIVE'; END IF;
    IF EXISTS (SELECT 1 FROM public.booking_rooms br
               WHERE br.room_id = v_room.id AND br.blocks_inventory
                 AND br.stay && daterange(v_check_in, v_check_out, '[)')) THEN
      RAISE EXCEPTION 'ROOM_UNAVAILABLE';
    END IF;
    IF EXISTS (SELECT 1 FROM public.room_blocks rb
               WHERE rb.room_id = v_room.id AND rb.status = 'active'
                 AND rb.span && daterange(v_check_in, v_check_out, '[)')) THEN
      RAISE EXCEPTION 'ROOM_BLOCKED';
    END IF;
    v_capacity := v_capacity + v_room.capacity;

    v_occ := LEAST(GREATEST(v_remaining, 1), v_room.capacity);
    v_remaining := GREATEST(v_remaining - v_occ, 0);
    v_price := COALESCE(v_room.price_override, public.room_rate(v_room.type_id, v_occ, v_meal));
    v_prices := v_prices || jsonb_build_object(v_room.id::text, v_price);
    v_subtotal := v_subtotal + ROUND(v_price * v_nights, 2);
  END LOOP;

  IF v_capacity = 0 THEN RAISE EXCEPTION 'ROOM_NOT_FOUND'; END IF;
  IF v_pax > v_capacity THEN RAISE EXCEPTION 'CAPACITY_EXCEEDED'; END IF;

  IF COALESCE(v_guest->>'email','') <> '' THEN
    SELECT id INTO v_guest_id FROM public.guests WHERE lower(email) = lower(v_guest->>'email');
  END IF;
  IF v_guest_id IS NULL THEN
    INSERT INTO public.guests (first_name, last_name, email, phone, country)
    VALUES (v_guest->>'first_name', v_guest->>'last_name', NULLIF(v_guest->>'email',''),
            NULLIF(v_guest->>'phone',''), NULLIF(v_guest->>'country',''))
    RETURNING id INTO v_guest_id;
  ELSE
    UPDATE public.guests SET
      first_name = COALESCE(NULLIF(v_guest->>'first_name',''), first_name),
      last_name  = COALESCE(NULLIF(v_guest->>'last_name',''), last_name),
      phone      = COALESCE(NULLIF(v_guest->>'phone',''), phone),
      country    = COALESCE(NULLIF(v_guest->>'country',''), country)
    WHERE id = v_guest_id;
  END IF;

  v_tax_amount := ROUND(v_subtotal * COALESCE(v_tax,0) / 100, 2);

  INSERT INTO public.bookings (property_id, guest_id, check_in, check_out, number_of_guests,
    number_of_adults, number_of_children, status, source, subtotal, tax_amount, total_amount,
    currency, special_requests, notes, created_by)
  VALUES (v_property, v_guest_id, v_check_in, v_check_out, v_pax,
    v_adults, v_children, v_status, v_source, v_subtotal, v_tax_amount, v_subtotal + v_tax_amount,
    COALESCE(v_currency,'USD'), NULLIF(payload->>'special_requests',''),
    'Meal plan: ' || CASE WHEN v_meal = 'bed_breakfast' THEN 'Bed & Breakfast' ELSE 'Bed only' END,
    auth.uid())
  RETURNING id, booking_reference INTO v_booking_id, v_reference;

  INSERT INTO public.booking_rooms (booking_id, room_id, check_in, check_out, price_per_night, number_of_nights, subtotal, currency)
  SELECT v_booking_id, r.id, v_check_in, v_check_out,
         (v_prices->>r.id::text)::numeric, v_nights,
         ROUND((v_prices->>r.id::text)::numeric * v_nights, 2), COALESCE(v_currency,'USD')
  FROM public.rooms r WHERE r.id = ANY(v_rooms);

  IF v_key IS NOT NULL THEN
    INSERT INTO public.booking_idempotency (key, booking_id) VALUES (v_key, v_booking_id);
  END IF;

  PERFORM public.log_audit('booking_created','booking', v_booking_id,
    jsonb_build_object('reference', v_reference, 'rooms', v_rooms, 'check_in', v_check_in,
                       'check_out', v_check_out, 'source', v_source, 'meal_plan', v_meal));

  RETURN jsonb_build_object('booking_id', v_booking_id, 'booking_reference', v_reference,
    'status', v_status, 'subtotal', v_subtotal, 'tax_amount', v_tax_amount,
    'total_amount', v_subtotal + v_tax_amount, 'currency', COALESCE(v_currency,'USD'), 'nights', v_nights);

EXCEPTION
  WHEN exclusion_violation THEN RAISE EXCEPTION 'ROOM_UNAVAILABLE';
  WHEN unique_violation THEN
    IF v_key IS NOT NULL THEN
      SELECT jsonb_build_object('booking_id', b.id, 'booking_reference', b.booking_reference,
             'status', b.status, 'total_amount', b.total_amount, 'currency', b.currency, 'idempotent_replay', true)
        INTO v_existing_result FROM public.bookings b
        JOIN public.booking_idempotency i ON i.booking_id = b.id WHERE i.key = v_key;
      IF v_existing_result IS NOT NULL THEN RETURN v_existing_result; END IF;
    END IF;
    RAISE;
END; $$;
GRANT EXECUTE ON FUNCTION public.create_booking(jsonb) TO anon, authenticated;