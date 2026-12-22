GRANT SELECT ON app.invitations TO app_api;
--> statement-breakpoint
GRANT INSERT ON app.organizations, app.org_members, app.invitations, app.pairing_codes TO app_api;
--> statement-breakpoint
GRANT UPDATE (name) ON app.organizations TO app_api;
--> statement-breakpoint
GRANT UPDATE (role) ON app.org_members TO app_api;
--> statement-breakpoint
GRANT UPDATE (revoked_at) ON app.booths TO app_api;
--> statement-breakpoint
GRANT DELETE ON app.org_members, app.invitations TO app_api;
--> statement-breakpoint
-- Semua fungsi di bawah dipakai sebelum organisasinya diketahui.
CREATE FUNCTION app.memberships_of(p_user uuid)
RETURNS TABLE (org_id uuid, org_name text, role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.org_id, o.name, m.role FROM app.org_members m
  JOIN app.organizations o ON o.id = m.org_id
  WHERE m.user_id = p_user ORDER BY m.created_at, m.org_id
$$;
--> statement-breakpoint
CREATE FUNCTION app.is_platform_admin(p_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (SELECT FROM app.platform_admins a WHERE a.user_id = p_user)
$$;
--> statement-breakpoint
CREATE FUNCTION app.resolve_booth(p_token bytea) RETURNS TABLE (org_id uuid, booth_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT b.org_id, b.id FROM app.booths b
  WHERE b.device_token_hash = p_token AND b.revoked_at IS NULL AND b.device_token_expires_at > now()
$$;
--> statement-breakpoint
-- Kode dikunci, dipakai, dan ditukar dengan token dalam satu transaksi, jadi hanya berlaku sekali.
CREATE FUNCTION app.pair_booth(
  p_code bytea, p_token bytea, p_token_expires timestamptz,
  p_new_booth uuid, p_current_booth uuid, p_audit uuid
) RETURNS TABLE (paired_org uuid, paired_booth uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_code app.pairing_codes%ROWTYPE;
  v_booth uuid;
BEGIN
  SELECT * INTO v_code FROM app.pairing_codes c
  WHERE c.code_hash = p_code AND c.used_at IS NULL AND c.expires_at > now() FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE app.events e SET status = 'live'
  WHERE e.id = v_code.event_id AND e.status IN ('published', 'live') AND e.ends_at > now();
  IF NOT FOUND THEN RETURN; END IF;

  UPDATE app.pairing_codes c SET used_at = now() WHERE c.id = v_code.id;

  -- Perangkat yang sudah dikenal tetap menjadi booth yang sama, supaya sesi lamanya masih bisa dikirim.
  UPDATE app.booths b
  SET name = v_code.booth_name, device_token_hash = p_token, device_token_expires_at = p_token_expires
  WHERE b.id = p_current_booth AND b.org_id = v_code.org_id AND b.revoked_at IS NULL
  RETURNING b.id INTO v_booth;
  IF v_booth IS NULL THEN
    v_booth := p_new_booth;
    INSERT INTO app.booths (id, org_id, name, device_token_hash, device_token_expires_at)
    VALUES (v_booth, v_code.org_id, v_code.booth_name, p_token, p_token_expires);
  END IF;

  INSERT INTO app.event_booths (org_id, event_id, booth_id)
  VALUES (v_code.org_id, v_code.event_id, v_booth) ON CONFLICT DO NOTHING;
  UPDATE app.booths b SET current_event_id = v_code.event_id WHERE b.id = v_booth;
  INSERT INTO app.audit_logs (id, org_id, actor_type, actor_id, action, target_id)
  VALUES (p_audit, v_code.org_id, 'booth', v_booth, 'booth.paired', v_code.event_id);
  RETURN QUERY SELECT v_code.org_id, v_booth;
END $$;
--> statement-breakpoint
CREATE FUNCTION app.accept_invitation(p_token bytea, p_user uuid, p_email text, p_audit uuid)
RETURNS TABLE (result text, joined_org uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_invite app.invitations%ROWTYPE;
BEGIN
  SELECT * INTO v_invite FROM app.invitations i
  WHERE i.token_hash = p_token AND i.accepted_at IS NULL AND i.expires_at > now() FOR UPDATE;
  IF NOT FOUND THEN RETURN QUERY SELECT 'not_found', NULL::uuid; RETURN; END IF;
  IF lower(v_invite.email) <> lower(p_email) THEN
    RETURN QUERY SELECT 'wrong_email', NULL::uuid; RETURN;
  END IF;
  INSERT INTO app.org_members (org_id, user_id, email, role)
  VALUES (v_invite.org_id, p_user, p_email, v_invite.role) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN RETURN QUERY SELECT 'already_member', NULL::uuid; RETURN; END IF;
  UPDATE app.invitations i SET accepted_at = now() WHERE i.id = v_invite.id;
  INSERT INTO app.audit_logs (id, org_id, actor_type, actor_id, action, target_id)
  VALUES (p_audit, v_invite.org_id, 'operator', p_user, 'member.joined', p_user);
  RETURN QUERY SELECT 'joined', v_invite.org_id;
END $$;
--> statement-breakpoint
-- Sama seperti sebelumnya, ditambah: foto yang sudah ada ikut memakai masa simpan berbayar.
CREATE OR REPLACE FUNCTION app.activate_event(p_event uuid, p_admin uuid, p_reference text, p_audit uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_org uuid;
  v_tier text;
  v_days int;
BEGIN
  IF NOT app.is_platform_admin(p_admin) THEN RETURN 'forbidden'; END IF;
  SELECT e.org_id, e.tier, e.retention_days INTO v_org, v_tier, v_days
  FROM app.events e WHERE e.id = p_event FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_tier = 'paid' THEN RETURN 'already_active'; END IF;
  UPDATE app.events e SET tier = 'paid' WHERE e.id = p_event;
  UPDATE app.photo_sessions s
  SET expires_at = greatest(s.expires_at, s.created_at + make_interval(days => v_days))
  WHERE s.event_id = p_event AND s.status IN ('uploading', 'ready');
  UPDATE app.qr_access q SET expires_at = s.expires_at
  FROM app.photo_sessions s
  WHERE s.id = q.session_id AND s.event_id = p_event AND s.status IN ('uploading', 'ready');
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
REVOKE ALL ON FUNCTION app.memberships_of(uuid), app.is_platform_admin(uuid), app.resolve_booth(bytea),
  app.pair_booth(bytea, bytea, timestamptz, uuid, uuid, uuid),
  app.accept_invitation(bytea, uuid, text, uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.memberships_of(uuid), app.is_platform_admin(uuid), app.resolve_booth(bytea),
  app.pair_booth(bytea, bytea, timestamptz, uuid, uuid, uuid),
  app.accept_invitation(bytea, uuid, text, uuid) TO app_api;
