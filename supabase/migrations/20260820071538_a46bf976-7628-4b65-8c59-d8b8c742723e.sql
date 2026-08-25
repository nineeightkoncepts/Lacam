
-- lock down internal helpers
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.is_staff(uuid) FROM anon, public;
REVOKE EXECUTE ON FUNCTION public.can_manage(uuid) FROM anon, public;

CREATE POLICY "Admins read idempotency keys" ON public.booking_idempotency FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(),'admin'));

-- ============ AUDIT HELPER ============
CREATE OR REPLACE FUNCTION public.log_audit(_action text, _entity_type text, _entity_id uuid, _metadata jsonb DEFAULT '{}')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_label text;
BEGIN
  SELECT COALESCE(full_name, email) INTO v_label FROM public.profiles WHERE id = auth.uid();
  INSERT INTO public.audit_logs (actor_id, actor_label, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), COALESCE(v_label,'guest/public'), _action, _entity_type, _entity_id, COALESCE(_metadata,'{}'));
END; $$;
REVOKE EXECUTE ON FUNCTION public.log_audit(text,text,uuid,jsonb) FROM anon, authenticated, public;

CREATE OR REPLACE FUNCTION public.require_staff(_min text DEFAULT 'front_desk')
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  IF _min = 'admin' AND NOT public.has_role(auth.uid(),'admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _min = 'manager' AND NOT (public.has_role(auth.uid(),'admin') OR public.has_role(auth.uid(),'manager')) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  IF _min = 'front_desk' AND NOT public.can_manage(auth.uid()) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
END; $$;
REVOKE EXECUTE ON FUNCTION public.require_staff(text) FROM anon, public;

-- ============ AVAILABILITY ENGINE ============
CREATE OR REPLACE FUNCTION public.search_availability(
  p_check_in date, p_check_out date, p_guests integer DEFAULT 1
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
           GREATEST((p_check_out - p_check_in), 0) AS nights
  )
  SELECT r.id, r.room_number, r.room_name, rt.id, rt.name,
         COALESCE(r.description, rt.description), COALESCE(r.image_url, rt.image_url),
         rt.amenities, rt.bed_configuration,
         COALESCE(r.capacity_override, rt.capacity),
         COALESCE(r.price_override, rt.base_price),
         req.nights::integer,
         ROUND(COALESCE(r.price_override, rt.base_price) * req.nights, 2),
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
GRANT EXECUTE ON FUNCTION public.search_availability(date,date,integer) TO anon, authenticated;

-- ============ RESERVATION TRANSACTION ============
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

  -- serialise concurrent attempts on the same rooms
  PERFORM 1 FROM public.rooms WHERE id = ANY(v_rooms) ORDER BY id FOR UPDATE;

  SELECT p.id, p.tax_percent, p.currency INTO v_property, v_tax, v_currency
  FROM public.properties p WHERE p.active ORDER BY p.created_at LIMIT 1;

  FOR v_room IN
    SELECT r.id, r.active, r.status,
           COALESCE(r.capacity_override, rt.capacity) AS capacity,
           COALESCE(r.price_override, rt.base_price) AS price
    FROM public.rooms r JOIN public.room_types rt ON rt.id = r.room_type_id
    WHERE r.id = ANY(v_rooms)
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
    v_subtotal := v_subtotal + ROUND(v_room.price * v_nights, 2);
  END LOOP;

  IF v_capacity = 0 THEN RAISE EXCEPTION 'ROOM_NOT_FOUND'; END IF;
  IF (v_adults + v_children) > v_capacity THEN RAISE EXCEPTION 'CAPACITY_EXCEEDED'; END IF;

  -- guest (match on email when provided)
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
    currency, special_requests, created_by)
  VALUES (v_property, v_guest_id, v_check_in, v_check_out, v_adults + v_children,
    v_adults, v_children, v_status, v_source, v_subtotal, v_tax_amount, v_subtotal + v_tax_amount,
    COALESCE(v_currency,'USD'), NULLIF(payload->>'special_requests',''), auth.uid())
  RETURNING id, booking_reference INTO v_booking_id, v_reference;

  INSERT INTO public.booking_rooms (booking_id, room_id, check_in, check_out, price_per_night, number_of_nights, subtotal, currency)
  SELECT v_booking_id, r.id, v_check_in, v_check_out,
         COALESCE(r.price_override, rt.base_price), v_nights,
         ROUND(COALESCE(r.price_override, rt.base_price) * v_nights, 2), COALESCE(v_currency,'USD')
  FROM public.rooms r JOIN public.room_types rt ON rt.id = r.room_type_id
  WHERE r.id = ANY(v_rooms);

  IF v_key IS NOT NULL THEN
    INSERT INTO public.booking_idempotency (key, booking_id) VALUES (v_key, v_booking_id);
  END IF;

  PERFORM public.log_audit('booking_created','booking', v_booking_id,
    jsonb_build_object('reference', v_reference, 'rooms', v_rooms, 'check_in', v_check_in, 'check_out', v_check_out, 'source', v_source));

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
