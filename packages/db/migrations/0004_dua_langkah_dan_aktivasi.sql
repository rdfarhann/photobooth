-- Sesi yang baru memakai kata sandi tidak boleh diterima bila akunnya sudah memasang verifikasi dua
-- langkah. Token tidak memuat informasi itu, jadi dibaca dari Supabase. Database lokal tidak punya
-- schema auth, sehingga tabelnya diperiksa dulu.
CREATE FUNCTION app.has_second_factor(p_user uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_found boolean;
BEGIN
  IF to_regclass('auth.mfa_factors') IS NULL THEN RETURN false; END IF;
  EXECUTE 'SELECT EXISTS (SELECT FROM auth.mfa_factors f WHERE f.user_id = $1 AND f.status = ''verified'')'
    INTO v_found USING p_user;
  RETURN v_found;
END $$;
--> statement-breakpoint
-- Lintas organisasi, jadi hanya mengembalikan baris bila pemanggilnya platform admin.
CREATE FUNCTION app.pending_activations(p_admin uuid)
RETURNS TABLE (event_id uuid, event_name text, org_name text, starts_at timestamptz,
  requested_at timestamptz, requested_by text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT e.id, e.name, o.name, e.starts_at, a.requested_at, coalesce(m.email, '')
  FROM app.activations a
  JOIN app.events e ON e.id = a.event_id
  JOIN app.organizations o ON o.id = a.org_id
  LEFT JOIN app.org_members m ON m.org_id = a.org_id AND m.user_id = a.requested_by
  WHERE a.activated_at IS NULL AND e.tier = 'free' AND app.is_platform_admin(p_admin)
  ORDER BY a.requested_at, e.id LIMIT 200
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.has_second_factor(uuid), app.pending_activations(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.has_second_factor(uuid), app.pending_activations(uuid) TO app_api;
