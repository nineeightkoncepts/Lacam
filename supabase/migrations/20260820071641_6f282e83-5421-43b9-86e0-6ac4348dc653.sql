
-- ============ STATUS TRANSITIONS ============
CREATE OR REPLACE FUNCTION public.set_booking_status(p_booking_id uuid, p_status public.booking_status, p_reason text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_current public.booking_status; v_allowed public.booking_status[];
BEGIN
  PERFORM public.require_staff('front_desk');
  SELECT status INTO v_current FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF v_current IS NULL THEN RAISE EXCEPTION 'BOOKING_NOT_FOUND'; END IF;

  v_allowed := CASE v_current
    WHEN 'pending'     THEN ARRAY['confirmed','cancelled','expired','no_show']::public.booking_status[]
    WHEN 'confirmed'   THEN ARRAY['checked_in','cancelled','no_show']::public.booking_status[]
    WHEN 'checked_in'  THEN ARRAY['checked_out']::public.booking_status[]
    ELSE ARRAY[]::public.booking_status[]
  END;
  IF NOT (p_status = ANY(v_allowed)) THEN
    RAISE EXCEPTION 'INVALID_STATUS_TRANSITION';
  END IF;

  UPDATE public.bookings SET
    status = p_status,
    cancelled_at = CASE WHEN p_status = 'cancelled' THEN now() ELSE cancelled_at END,
    cancelled_by = CASE WHEN p_status = 'cancelled' THEN auth.uid() ELSE cancelled_by END,
    cancellation_reason = CASE WHEN p_status = 'cancelled' THEN p_reason ELSE cancellation_reason END,
    sync_status = CASE WHEN sync_status = 'synced' THEN 'pending'::public.sync_status ELSE sync_status END
  WHERE id = p_booking_id;

  PERFORM public.log_audit(
    CASE p_status WHEN 'cancelled' THEN 'booking_cancelled' WHEN 'confirmed' THEN 'booking_confirmed' ELSE 'booking_modified' END,
    'booking', p_booking_id, jsonb_build_object('from', v_current, 'to', p_status, 'reason', p_reason));

  RETURN jsonb_build_object('booking_id', p_booking_id, 'status', p_status);
END; $$;
REVOKE EXECUTE ON FUNCTION public.set_booking_status(uuid, public.booking_status, text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.set_booking_status(uuid, public.booking_status, text) TO authenticated;

-- ============ CHANGE DATES ============
CREATE OR REPLACE FUNCTION public.update_booking_stay(p_booking_id uuid, p_check_in date, p_check_out date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_nights int; v_b record; v_subtotal numeric(12,2) := 0; v_tax numeric(5,2); v_tax_amount numeric(12,2);
BEGIN
  PERFORM public.require_staff('front_desk');
  IF p_check_out <= p_check_in THEN RAISE EXCEPTION 'INVALID_DATES'; END IF;
  SELECT * INTO v_b FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF v_b IS NULL THEN RAISE EXCEPTION 'BOOKING_NOT_FOUND'; END IF;
  IF v_b.status IN ('cancelled','checked_out','no_show','expired') THEN RAISE EXCEPTION 'BOOKING_NOT_EDITABLE'; END IF;
  v_nights := p_check_out - p_check_in;

  PERFORM 1 FROM public.rooms WHERE id IN (SELECT room_id FROM public.booking_rooms WHERE booking_id = p_booking_id) ORDER BY id FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM public.booking_rooms br
    JOIN public.booking_rooms other ON other.room_id = br.room_id AND other.booking_id <> p_booking_id
    WHERE br.booking_id = p_booking_id AND other.blocks_inventory
      AND other.stay && daterange(p_check_in, p_check_out, '[)')
  ) THEN RAISE EXCEPTION 'ROOM_UNAVAILABLE'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.booking_rooms br
    JOIN public.room_blocks rb ON rb.room_id = br.room_id AND rb.status = 'active'
    WHERE br.booking_id = p_booking_id AND rb.span && daterange(p_check_in, p_check_out, '[)')
  ) THEN RAISE EXCEPTION 'ROOM_BLOCKED'; END IF;

  UPDATE public.booking_rooms SET check_in = p_check_in, check_out = p_check_out,
    number_of_nights = v_nights, subtotal = ROUND(price_per_night * v_nights, 2)
  WHERE booking_id = p_booking_id;

  SELECT COALESCE(SUM(subtotal),0) INTO v_subtotal FROM public.booking_rooms WHERE booking_id = p_booking_id;
  SELECT tax_percent INTO v_tax FROM public.properties WHERE id = v_b.property_id;
  v_tax_amount := ROUND(v_subtotal * COALESCE(v_tax,0) / 100, 2);

  UPDATE public.bookings SET check_in = p_check_in, check_out = p_check_out,
    subtotal = v_subtotal, tax_amount = v_tax_amount,
    total_amount = v_subtotal + v_tax_amount - discount_amount,
    sync_status = CASE WHEN sync_status = 'synced' THEN 'pending'::public.sync_status ELSE sync_status END
  WHERE id = p_booking_id;

  PERFORM public.log_audit('booking_modified','booking', p_booking_id,
    jsonb_build_object('check_in', p_check_in, 'check_out', p_check_out));
  RETURN jsonb_build_object('booking_id', p_booking_id, 'check_in', p_check_in, 'check_out', p_check_out, 'total_amount', v_subtotal + v_tax_amount);
EXCEPTION WHEN exclusion_violation THEN RAISE EXCEPTION 'ROOM_UNAVAILABLE';
END; $$;
REVOKE EXECUTE ON FUNCTION public.update_booking_stay(uuid,date,date) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.update_booking_stay(uuid,date,date) TO authenticated;

-- ============ CHANGE ROOM ============
CREATE OR REPLACE FUNCTION public.reassign_booking_room(p_booking_room_id uuid, p_new_room_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_br record; v_price numeric(12,2); v_subtotal numeric(12,2); v_tax numeric(5,2); v_tax_amount numeric(12,2); v_prop uuid;
BEGIN
  PERFORM public.require_staff('front_desk');
  SELECT * INTO v_br FROM public.booking_rooms WHERE id = p_booking_room_id FOR UPDATE;
  IF v_br IS NULL THEN RAISE EXCEPTION 'BOOKING_ROOM_NOT_FOUND'; END IF;

  PERFORM 1 FROM public.rooms WHERE id = p_new_room_id FOR UPDATE;

  SELECT COALESCE(r.price_override, rt.base_price) INTO v_price
  FROM public.rooms r JOIN public.room_types rt ON rt.id = r.room_type_id
  WHERE r.id = p_new_room_id AND r.active AND r.status <> 'inactive';
  IF v_price IS NULL THEN RAISE EXCEPTION 'ROOM_INACTIVE'; END IF;

  IF EXISTS (SELECT 1 FROM public.booking_rooms br WHERE br.room_id = p_new_room_id AND br.blocks_inventory
             AND br.id <> p_booking_room_id AND br.stay && daterange(v_br.check_in, v_br.check_out, '[)'))
  THEN RAISE EXCEPTION 'ROOM_UNAVAILABLE'; END IF;
  IF EXISTS (SELECT 1 FROM public.room_blocks rb WHERE rb.room_id = p_new_room_id AND rb.status = 'active'
             AND rb.span && daterange(v_br.check_in, v_br.check_out, '[)'))
  THEN RAISE EXCEPTION 'ROOM_BLOCKED'; END IF;

  UPDATE public.booking_rooms SET room_id = p_new_room_id, price_per_night = v_price,
    subtotal = ROUND(v_price * number_of_nights, 2) WHERE id = p_booking_room_id;

  SELECT COALESCE(SUM(subtotal),0) INTO v_subtotal FROM public.booking_rooms WHERE booking_id = v_br.booking_id;
  SELECT property_id INTO v_prop FROM public.bookings WHERE id = v_br.booking_id;
  SELECT tax_percent INTO v_tax FROM public.properties WHERE id = v_prop;
  v_tax_amount := ROUND(v_subtotal * COALESCE(v_tax,0)/100, 2);
  UPDATE public.bookings SET subtotal = v_subtotal, tax_amount = v_tax_amount,
    total_amount = v_subtotal + v_tax_amount - discount_amount,
    sync_status = CASE WHEN sync_status = 'synced' THEN 'pending'::public.sync_status ELSE sync_status END
  WHERE id = v_br.booking_id;

  PERFORM public.log_audit('room_changed','booking', v_br.booking_id,
    jsonb_build_object('from_room', v_br.room_id, 'to_room', p_new_room_id));
  RETURN jsonb_build_object('booking_id', v_br.booking_id, 'room_id', p_new_room_id);
EXCEPTION WHEN exclusion_violation THEN RAISE EXCEPTION 'ROOM_UNAVAILABLE';
END; $$;
REVOKE EXECUTE ON FUNCTION public.reassign_booking_room(uuid,uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.reassign_booking_room(uuid,uuid) TO authenticated;

-- ============ ROOM BLOCKS ============
CREATE OR REPLACE FUNCTION public.block_room(p_room_id uuid, p_start date, p_end date, p_reason public.block_reason DEFAULT 'maintenance', p_notes text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM public.require_staff('manager');
  IF p_end <= p_start THEN RAISE EXCEPTION 'INVALID_DATES'; END IF;
  PERFORM 1 FROM public.rooms WHERE id = p_room_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.booking_rooms br WHERE br.room_id = p_room_id AND br.blocks_inventory
             AND br.stay && daterange(p_start, p_end, '[)'))
  THEN RAISE EXCEPTION 'ROOM_HAS_BOOKINGS'; END IF;

  INSERT INTO public.room_blocks (room_id, start_date, end_date, reason, notes, created_by)
  VALUES (p_room_id, p_start, p_end, p_reason, p_notes, auth.uid()) RETURNING id INTO v_id;

  PERFORM public.log_audit('room_blocked','room', p_room_id,
    jsonb_build_object('block_id', v_id, 'start', p_start, 'end', p_end, 'reason', p_reason));
  RETURN jsonb_build_object('block_id', v_id);
EXCEPTION WHEN exclusion_violation THEN RAISE EXCEPTION 'BLOCK_OVERLAPS_EXISTING';
END; $$;
REVOKE EXECUTE ON FUNCTION public.block_room(uuid,date,date,public.block_reason,text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.block_room(uuid,date,date,public.block_reason,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.unblock_room(p_block_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_room uuid;
BEGIN
  PERFORM public.require_staff('manager');
  UPDATE public.room_blocks SET status = 'released' WHERE id = p_block_id RETURNING room_id INTO v_room;
  IF v_room IS NULL THEN RAISE EXCEPTION 'BLOCK_NOT_FOUND'; END IF;
  PERFORM public.log_audit('room_unblocked','room', v_room, jsonb_build_object('block_id', p_block_id));
  RETURN jsonb_build_object('block_id', p_block_id, 'status','released');
END; $$;
REVOKE EXECUTE ON FUNCTION public.unblock_room(uuid) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.unblock_room(uuid) TO authenticated;

-- ============ PAYMENTS ============
CREATE OR REPLACE FUNCTION public.record_payment(p_booking_id uuid, p_amount numeric, p_method text DEFAULT 'cash', p_provider text DEFAULT 'manual', p_reference text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_total numeric(12,2); v_paid numeric(12,2); v_currency text; v_id uuid; v_status public.payment_status;
BEGIN
  PERFORM public.require_staff('front_desk');
  IF p_amount <= 0 THEN RAISE EXCEPTION 'INVALID_AMOUNT'; END IF;
  SELECT total_amount, currency INTO v_total, v_currency FROM public.bookings WHERE id = p_booking_id FOR UPDATE;
  IF v_total IS NULL THEN RAISE EXCEPTION 'BOOKING_NOT_FOUND'; END IF;

  INSERT INTO public.payments (booking_id, provider, provider_reference, amount, currency, status, payment_method, paid_at, recorded_by)
  VALUES (p_booking_id, p_provider, p_reference, p_amount, v_currency, 'paid', p_method, now(), auth.uid())
  RETURNING id INTO v_id;

  SELECT COALESCE(SUM(amount),0) INTO v_paid FROM public.payments WHERE booking_id = p_booking_id AND status = 'paid';
  v_status := CASE WHEN v_paid >= v_total THEN 'paid' ELSE 'pending' END;
  UPDATE public.bookings SET payment_status = v_status WHERE id = p_booking_id;

  PERFORM public.log_audit('payment_updated','booking', p_booking_id,
    jsonb_build_object('payment_id', v_id, 'amount', p_amount, 'paid_total', v_paid));
  RETURN jsonb_build_object('payment_id', v_id, 'paid_total', v_paid, 'payment_status', v_status);
END; $$;
REVOKE EXECUTE ON FUNCTION public.record_payment(uuid,numeric,text,text,text) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.record_payment(uuid,numeric,text,text,text) TO authenticated;

-- ============ DASHBOARD ============
CREATE OR REPLACE FUNCTION public.dashboard_summary(p_date date DEFAULT CURRENT_DATE)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v jsonb; v_rooms int; v_occupied int;
BEGIN
  PERFORM public.require_staff('front_desk');
  SELECT count(*) INTO v_rooms FROM public.rooms WHERE active AND status <> 'inactive';
  SELECT count(DISTINCT br.room_id) INTO v_occupied FROM public.booking_rooms br
    JOIN public.bookings b ON b.id = br.booking_id
   WHERE br.blocks_inventory AND b.status IN ('confirmed','checked_in')
     AND br.stay @> p_date;

  SELECT jsonb_build_object(
    'date', p_date,
    'total_rooms', v_rooms,
    'occupied_rooms', v_occupied,
    'available_rooms', GREATEST(v_rooms - v_occupied, 0),
    'occupancy_rate', CASE WHEN v_rooms > 0 THEN ROUND(v_occupied::numeric * 100 / v_rooms, 1) ELSE 0 END,
    'arrivals', (SELECT count(*) FROM public.bookings WHERE check_in = p_date AND status IN ('pending','confirmed')),
    'departures', (SELECT count(*) FROM public.bookings WHERE check_out = p_date AND status IN ('checked_in','confirmed')),
    'pending', (SELECT count(*) FROM public.bookings WHERE status = 'pending'),
    'confirmed', (SELECT count(*) FROM public.bookings WHERE status = 'confirmed'),
    'in_house', (SELECT count(*) FROM public.bookings WHERE status = 'checked_in'),
    'revenue_month', (SELECT COALESCE(SUM(amount),0) FROM public.payments
                      WHERE status = 'paid' AND paid_at >= date_trunc('month', p_date::timestamptz)),
    'outstanding', (SELECT COALESCE(SUM(b.total_amount),0) - COALESCE((SELECT SUM(p.amount) FROM public.payments p
                        JOIN public.bookings b2 ON b2.id = p.booking_id
                        WHERE p.status='paid' AND b2.status NOT IN ('cancelled','no_show','expired')),0)
                    FROM public.bookings b WHERE b.status NOT IN ('cancelled','no_show','expired'))
  ) INTO v;
  RETURN v;
END; $$;
REVOKE EXECUTE ON FUNCTION public.dashboard_summary(date) FROM anon, public;
GRANT EXECUTE ON FUNCTION public.dashboard_summary(date) TO authenticated;
