-- Role yang dipakai API di setiap transaksi. Bukan pemilik tabel, jadi RLS selalu berlaku.
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_api') THEN
    CREATE ROLE app_api NOLOGIN;
  END IF;
  EXECUTE format('GRANT app_api TO %I', current_user);
END $$;
--> statement-breakpoint
GRANT USAGE ON SCHEMA app TO app_api;
--> statement-breakpoint
-- Hak diberikan per tabel dan seperlunya. Tabel baru tidak bisa dibuka sebelum ditambahkan di sini.
GRANT SELECT ON
  app.organizations, app.org_members, app.photo_layouts, app.booths, app.event_booths,
  app.pairing_codes, app.activations, app.audit_logs, app.events, app.frames, app.templates,
  app.event_templates, app.photo_sessions, app.photos, app.qr_access, app.galleries,
  app.deletion_requests
TO app_api;
--> statement-breakpoint
GRANT INSERT ON
  app.events, app.templates, app.event_templates, app.galleries, app.activations,
  app.photo_sessions, app.photos, app.qr_access, app.deletion_requests, app.audit_logs
TO app_api;
--> statement-breakpoint
-- Kolom tier sengaja tidak ada di sini.
GRANT UPDATE (name, status, starts_at, ends_at, timezone, retention_days, max_retakes,
  share_raw_photos, branding) ON app.events TO app_api;
--> statement-breakpoint
GRANT UPDATE (last_seen_at, health) ON app.booths TO app_api;
--> statement-breakpoint
GRANT UPDATE (status) ON app.photo_sessions TO app_api;
--> statement-breakpoint
GRANT UPDATE (revoked_at) ON app.qr_access TO app_api;
--> statement-breakpoint
GRANT DELETE ON app.event_templates TO app_api;
--> statement-breakpoint
-- Tamu membuka QR sebelum organisasinya diketahui.
CREATE FUNCTION app.resolve_qr(p_hash bytea) RETURNS TABLE (org_id uuid, session_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT q.org_id, q.session_id FROM app.qr_access q
  WHERE q.token_hash = p_hash AND q.revoked_at IS NULL AND q.expires_at > now()
$$;
--> statement-breakpoint
-- Aktivasi lintas organisasi. Memeriksa sendiri bahwa pelakunya platform admin.
CREATE FUNCTION app.activate_event(p_event uuid, p_admin uuid, p_reference text, p_audit uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_org uuid;
  v_tier text;
BEGIN
  IF NOT EXISTS (SELECT FROM app.platform_admins a WHERE a.user_id = p_admin) THEN
    RETURN 'forbidden';
  END IF;
  SELECT e.org_id, e.tier INTO v_org, v_tier FROM app.events e WHERE e.id = p_event FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  IF v_tier = 'paid' THEN
    RETURN 'already_active';
  END IF;
  UPDATE app.events SET tier = 'paid' WHERE id = p_event;
  INSERT INTO app.activations AS a
    (event_id, org_id, requested_by, activated_by, activated_at, payment_reference)
  VALUES (p_event, v_org, p_admin, p_admin, now(), p_reference)
  ON CONFLICT (event_id) DO UPDATE
    SET activated_by = p_admin, activated_at = now(), payment_reference = p_reference;
  INSERT INTO app.audit_logs (id, org_id, actor_type, actor_id, action, target_id)
  VALUES (p_audit, v_org, 'platform_admin', p_admin, 'event.activated', p_event);
  RETURN 'activated';
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.resolve_qr(bytea), app.activate_event(uuid, uuid, text, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.resolve_qr(bytea), app.activate_event(uuid, uuid, text, uuid) TO app_api;
