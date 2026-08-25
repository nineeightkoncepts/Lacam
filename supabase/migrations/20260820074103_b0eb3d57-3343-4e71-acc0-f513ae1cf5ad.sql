CREATE OR REPLACE FUNCTION public.claim_initial_admin()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'NOT_AUTHENTICATED'; END IF;
  IF EXISTS (SELECT 1 FROM public.user_roles) THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  INSERT INTO public.user_roles (user_id, role) VALUES (v_uid, 'admin')
    ON CONFLICT (user_id, role) DO NOTHING;
  PERFORM public.log_audit('initial_admin_claimed','user', v_uid, '{}'::jsonb);
  RETURN jsonb_build_object('granted', true);
END; $$;

CREATE OR REPLACE FUNCTION public.grant_staff_role(p_email text, p_role app_role)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_uid uuid;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN RAISE EXCEPTION 'FORBIDDEN'; END IF;
  SELECT id INTO v_uid FROM public.profiles WHERE lower(email) = lower(p_email);
  IF v_uid IS NULL THEN RAISE EXCEPTION 'USER_NOT_FOUND'; END IF;
  DELETE FROM public.user_roles WHERE user_id = v_uid;
  INSERT INTO public.user_roles (user_id, role) VALUES (v_uid, p_role);
  PERFORM public.log_audit('role_granted','user', v_uid, jsonb_build_object('role', p_role));
  RETURN jsonb_build_object('user_id', v_uid, 'role', p_role);
END; $$;

CREATE OR REPLACE FUNCTION public.my_access()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('authenticated', false); END IF;
  RETURN jsonb_build_object(
    'authenticated', true,
    'user_id', v_uid,
    'roles', COALESCE((SELECT jsonb_agg(role) FROM public.user_roles WHERE user_id = v_uid), '[]'::jsonb),
    'is_staff', public.is_staff(v_uid),
    'can_manage', public.can_manage(v_uid),
    'is_admin', public.has_role(v_uid,'admin'),
    'staff_exists', EXISTS (SELECT 1 FROM public.user_roles)
  );
END; $$;

REVOKE ALL ON FUNCTION public.claim_initial_admin() FROM anon;
REVOKE ALL ON FUNCTION public.grant_staff_role(text, app_role) FROM anon;
GRANT EXECUTE ON FUNCTION public.claim_initial_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.grant_staff_role(text, app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION public.my_access() TO authenticated;