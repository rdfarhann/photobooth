INSERT INTO app.orders (id, org_id, event_id, plan_id, plan_name, price, days, devices, status,
  requested_by, requested_at, decided_by, decided_at, payment_reference, note, starts_at, ends_at)
SELECT gen_random_uuid(), a.org_id, a.event_id, p.id, p.name,
  CASE WHEN a.activated_at IS NULL THEN p.price ELSE 0 END, p.days, 1,
  CASE WHEN a.activated_at IS NULL THEN 'requested' ELSE 'active' END,
  a.requested_by, a.requested_at, a.activated_by, a.activated_at, a.payment_reference,
  'Dipindahkan dari versi 0.8', e.paid_from, e.paid_until
FROM app.activations a
JOIN app.events e ON e.id = a.event_id
JOIN app.plans p ON p.id =
  CASE WHEN e.ends_at - e.starts_at <= interval '3 days' THEN 'event-3' ELSE 'event-7' END;
--> statement-breakpoint
DROP POLICY "tenant" ON "app"."activations" CASCADE;
--> statement-breakpoint
DROP POLICY "insert_request" ON "app"."activations" CASCADE;
--> statement-breakpoint
DROP TABLE "app"."activations" CASCADE;
--> statement-breakpoint
DROP FUNCTION app.pending_activations(uuid);
--> statement-breakpoint
DROP FUNCTION app.activate_event(uuid, uuid, text, uuid);
--> statement-breakpoint
GRANT SELECT ON app.plans, app.orders TO app_api;
--> statement-breakpoint
GRANT INSERT ON app.orders TO app_api;
--> statement-breakpoint
-- Mengganti pilihan paket selama pengajuannya belum diperiksa.
GRANT UPDATE (plan_id, plan_name, price, days, devices, requested_by, requested_at) ON app.orders TO app_api;
--> statement-breakpoint
GRANT UPDATE (photo_again) ON app.events TO app_api;
--> statement-breakpoint
CREATE FUNCTION app.grace(p_kind text) RETURNS interval
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE WHEN p_kind = 'booth' THEN interval '3 days' ELSE interval '0' END
$$;
--> statement-breakpoint
-- Pengajuan yang sudah diputuskan tidak bisa diubah lagi, juga oleh kesalahan di kode API.
CREATE FUNCTION app.protect_order() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF OLD.status <> 'requested' THEN RAISE EXCEPTION 'order_decided'; END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER protect_order BEFORE UPDATE ON app.orders FOR EACH ROW EXECUTE FUNCTION app.protect_order();
--> statement-breakpoint
-- Event berbayar yang belum mulai boleh dipindah, dan masa aktifnya ikut. Setelah mulai, jadwalnya
-- terkunci. Fungsi pemilik mengubah paid_from bersamaan, jadi tidak tertahan di sini.
CREATE FUNCTION app.follow_event_start() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.kind = 'event' AND OLD.paid_from IS NOT NULL
    AND NEW.starts_at <> OLD.starts_at AND NEW.paid_from = OLD.paid_from THEN
    IF OLD.paid_from <= now() THEN RAISE EXCEPTION 'paid_event_started'; END IF;
    NEW.paid_until := NEW.starts_at + (OLD.paid_until - OLD.paid_from);
    NEW.paid_from := NEW.starts_at;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER follow_event_start BEFORE UPDATE OF starts_at ON app.events FOR EACH ROW EXECUTE FUNCTION app.follow_event_start();
--> statement-breakpoint
-- Foto yang sudah ada ikut memakai masa simpan berbayar.
CREATE FUNCTION app.extend_retention(p_event uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE app.photo_sessions s
  SET expires_at = greatest(s.expires_at, s.created_at + make_interval(days => e.retention_days))
  FROM app.events e
  WHERE e.id = p_event AND s.event_id = e.id AND s.status IN ('uploading', 'ready');
  UPDATE app.qr_access q SET expires_at = s.expires_at
  FROM app.photo_sessions s
  WHERE s.id = q.session_id AND s.event_id = p_event AND s.status IN ('uploading', 'ready');
$$;
--> statement-breakpoint
CREATE FUNCTION app.activate_order(p_order uuid, p_admin uuid, p_reference text, p_audit uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o app.orders%ROWTYPE;
  e app.events%ROWTYPE;
  v_from timestamptz;
  v_renewal boolean;
BEGIN
  IF NOT app.is_platform_admin(p_admin) THEN RETURN 'forbidden'; END IF;
  SELECT * INTO o FROM app.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF o.status <> 'requested' THEN RETURN 'already_decided'; END IF;
  SELECT * INTO e FROM app.events WHERE id = o.event_id FOR UPDATE;
  -- Perpanjangan menyambung masa yang lama, termasuk saat tenggang. Selain itu dihitung sejak event
  -- mulai, atau sejak sekarang untuk booth tetap dan event yang sudah berjalan.
  v_renewal := e.paid_until IS NOT NULL AND now() <= e.paid_until + app.grace(e.kind);
  v_from := CASE
    WHEN v_renewal THEN e.paid_until
    WHEN e.kind = 'event' THEN greatest(e.starts_at, now())
    ELSE now() END;
  UPDATE app.events SET tier = 'paid', plan_id = o.plan_id, max_devices = o.devices,
    paid_from = CASE WHEN v_renewal THEN e.paid_from ELSE v_from END,
    paid_until = v_from + make_interval(days => o.days)
  WHERE id = e.id;
  PERFORM app.extend_retention(e.id);
  UPDATE app.orders SET status = 'active', decided_by = p_admin, decided_at = now(),
    payment_reference = p_reference, starts_at = v_from,
    ends_at = v_from + make_interval(days => o.days)
  WHERE id = p_order;
  INSERT INTO app.audit_logs (id, org_id, actor_type, actor_id, action, target_id, note)
  VALUES (p_audit, o.org_id, 'platform_admin', p_admin, 'order.activated', e.id,
    o.plan_name || ', ' || p_reference);
  RETURN 'done';
END $$;
--> statement-breakpoint
CREATE FUNCTION app.reject_order(p_order uuid, p_admin uuid, p_reason text, p_audit uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  o app.orders%ROWTYPE;
BEGIN
  IF NOT app.is_platform_admin(p_admin) THEN RETURN 'forbidden'; END IF;
  SELECT * INTO o FROM app.orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF o.status <> 'requested' THEN RETURN 'already_decided'; END IF;
  UPDATE app.orders SET status = 'rejected', decided_by = p_admin, decided_at = now(), note = p_reason
  WHERE id = p_order;
  INSERT INTO app.audit_logs (id, org_id, actor_type, actor_id, action, target_id, note)
  VALUES (p_audit, o.org_id, 'platform_admin', p_admin, 'order.rejected', o.event_id,
    o.plan_name || ': ' || p_reason);
  RETURN 'done';
END $$;
--> statement-breakpoint
CREATE FUNCTION app.adjust_plan(p_event uuid, p_admin uuid, p_plan text, p_until timestamptz,
  p_devices int, p_event_start timestamptz, p_reason text, p_audit uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  e app.events%ROWTYPE;
  v_from timestamptz;
BEGIN
  IF NOT app.is_platform_admin(p_admin) THEN RETURN 'forbidden'; END IF;
  SELECT * INTO e FROM app.events WHERE id = p_event FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF NOT EXISTS (SELECT FROM app.plans p WHERE p.id = p_plan AND p.kind IN (e.kind, 'any')) THEN
    RETURN 'wrong_plan';
  END IF;
  IF p_event_start IS NOT NULL AND e.kind <> 'event' THEN RETURN 'wrong_plan'; END IF;
  v_from := coalesce(p_event_start, e.paid_from,
    CASE WHEN e.kind = 'event' THEN greatest(e.starts_at, now()) ELSE now() END);
  IF p_until <= v_from THEN RETURN 'invalid_period'; END IF;
  UPDATE app.events SET tier = 'paid', plan_id = p_plan, max_devices = p_devices,
    paid_from = v_from, paid_until = p_until,
    starts_at = coalesce(p_event_start, e.starts_at),
    ends_at = e.ends_at + (coalesce(p_event_start, e.starts_at) - e.starts_at)
  WHERE id = e.id;
  PERFORM app.extend_retention(e.id);
  INSERT INTO app.audit_logs (id, org_id, actor_type, actor_id, action, target_id, note)
  VALUES (p_audit, e.org_id, 'platform_admin', p_admin, 'plan.adjusted', e.id, p_reason);
  RETURN 'done';
END $$;
--> statement-breakpoint
CREATE FUNCTION app.set_suspension(p_org uuid, p_admin uuid, p_suspended boolean, p_reason text, p_audit uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT app.is_platform_admin(p_admin) THEN RETURN 'forbidden'; END IF;
  UPDATE app.organizations SET suspended_at = CASE WHEN p_suspended THEN now() END,
    suspended_reason = CASE WHEN p_suspended THEN p_reason END
  WHERE id = p_org;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  INSERT INTO app.audit_logs (id, org_id, actor_type, actor_id, action, target_id, note)
  VALUES (p_audit, p_org, 'platform_admin', p_admin,
    CASE WHEN p_suspended THEN 'organization.suspended' ELSE 'organization.resumed' END, p_org, p_reason);
  RETURN 'done';
END $$;
--> statement-breakpoint
CREATE FUNCTION app.save_plan(p_admin uuid, p_id text, p_name text, p_price int, p_days int,
  p_devices int, p_offered boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT app.is_platform_admin(p_admin) THEN RETURN 'forbidden'; END IF;
  UPDATE app.plans SET name = p_name, price = p_price, days = p_days, devices = p_devices,
    offered = p_offered AND kind <> 'any', updated_by = p_admin, updated_at = now()
  WHERE id = p_id;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  RETURN 'done';
END $$;
--> statement-breakpoint
-- Semua bacaan lintas organisasi mengembalikan NULL bila pemanggilnya bukan pemilik sawostudio.
-- Isinya hanya angka dan status; alamat foto dan token tamu tidak pernah ikut.
CREATE FUNCTION app.admin_orders(p_admin uuid, p_org uuid, p_open boolean) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN app.is_platform_admin(p_admin) THEN (
    SELECT coalesce(jsonb_agg(x.item), '[]') FROM (
      SELECT jsonb_build_object(
    'id', o.id, 'eventId', o.event_id, 'eventName', e.name, 'planName', o.plan_name,
    'price', o.price, 'days', o.days, 'status', o.status, 'requestedAt', o.requested_at,
    'decidedAt', o.decided_at, 'startsAt', o.starts_at, 'endsAt', o.ends_at, 'note', o.note,
    'organizationId', o.org_id, 'organizationName', g.name,
    'requestedBy', coalesce(m.email, ''), 'paymentReference', o.payment_reference) AS item
      FROM app.orders o
      JOIN app.events e ON e.id = o.event_id
      JOIN app.organizations g ON g.id = o.org_id
      LEFT JOIN app.org_members m ON m.org_id = o.org_id AND m.user_id = o.requested_by
      WHERE (p_org IS NULL OR o.org_id = p_org) AND (NOT p_open OR o.status = 'requested')
      ORDER BY (o.status = 'requested') DESC,
        CASE WHEN o.status = 'requested' THEN o.requested_at END, o.decided_at DESC, o.id
      LIMIT 200
    ) x
  ) END
$$;
--> statement-breakpoint
CREATE FUNCTION app.admin_customers(p_admin uuid, p_org uuid, p_search text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN app.is_platform_admin(p_admin) THEN (
    SELECT coalesce(jsonb_agg(x.item), '[]') FROM (
      SELECT jsonb_build_object(
        'id', g.id, 'name', g.name, 'createdAt', g.created_at,
        'suspended', g.suspended_at IS NOT NULL,
        'ownerEmail', coalesce((SELECT m.email FROM app.org_members m
          WHERE m.org_id = g.id AND m.role = 'owner' ORDER BY m.created_at LIMIT 1), ''),
        'plans', (SELECT coalesce(jsonb_agg(DISTINCT p.name), '[]') FROM app.events e
          JOIN app.plans p ON p.id = e.plan_id
          WHERE e.org_id = g.id AND e.paid_until + app.grace(e.kind) > now()),
        'nextExpiry', (SELECT min(e.paid_until) FROM app.events e
          WHERE e.org_id = g.id AND e.paid_until + app.grace(e.kind) > now()),
        'booths', (SELECT count(*) FROM app.booths b
          WHERE b.org_id = g.id AND b.revoked_at IS NULL),
        'sessions30Days', (SELECT count(*) FROM app.photo_sessions s
          WHERE s.org_id = g.id AND s.created_at > now() - interval '30 days'),
        'storageBytes', (SELECT coalesce(sum(f.bytes), 0) FROM app.photos f
          JOIN app.photo_sessions s ON s.id = f.session_id
          WHERE f.org_id = g.id AND f.uploaded_at IS NOT NULL AND s.status IN ('uploading', 'ready'))
      ) AS item
      FROM app.organizations g
      WHERE (p_org IS NULL OR g.id = p_org) AND (p_search = ''
        OR strpos(lower(g.name), lower(p_search)) > 0
        OR EXISTS (SELECT FROM app.org_members m
          WHERE m.org_id = g.id AND strpos(lower(m.email), lower(p_search)) > 0))
      ORDER BY g.created_at DESC, g.id LIMIT 200
    ) x
  ) END
$$;
--> statement-breakpoint
CREATE FUNCTION app.admin_customer(p_admin uuid, p_org uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (app.admin_customers(p_admin, g.id, '') -> 0) || jsonb_build_object(
    'suspendedReason', g.suspended_reason,
    'members', (SELECT coalesce(jsonb_agg(jsonb_build_object('email', m.email, 'role', m.role)
      ORDER BY m.created_at), '[]') FROM app.org_members m WHERE m.org_id = g.id),
    'events', (SELECT coalesce(jsonb_agg(x.item), '[]') FROM (
      SELECT jsonb_build_object('id', e.id, 'name', e.name, 'kind', e.kind, 'status', e.status,
        'startsAt', e.starts_at, 'endsAt', e.ends_at, 'timezone', e.timezone,
        'planId', e.plan_id, 'planName', p.name, 'paidFrom', e.paid_from, 'paidUntil', e.paid_until,
        'devices', e.max_devices,
        'sessions', (SELECT count(*) FROM app.photo_sessions s WHERE s.event_id = e.id)) AS item
      FROM app.events e LEFT JOIN app.plans p ON p.id = e.plan_id
      WHERE e.org_id = g.id ORDER BY e.starts_at DESC, e.id LIMIT 100) x),
    'orders', app.admin_orders(p_admin, g.id, false),
    'history', (SELECT coalesce(jsonb_agg(x.item), '[]') FROM (
      SELECT jsonb_build_object('id', a.id, 'at', a.created_at, 'action', a.action, 'note', a.note,
        'actor', CASE a.actor_type WHEN 'platform_admin' THEN 'sawostudio' WHEN 'booth' THEN 'Booth'
          ELSE coalesce(m.email, 'Penyewa') END) AS item
      FROM app.audit_logs a
      LEFT JOIN app.org_members m ON m.org_id = a.org_id AND m.user_id = a.actor_id
      WHERE a.org_id = g.id ORDER BY a.created_at DESC, a.id LIMIT 50) x)
  )
  FROM app.organizations g WHERE g.id = p_org AND app.is_platform_admin(p_admin)
$$;
--> statement-breakpoint
CREATE FUNCTION app.admin_summary(p_admin uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH paid AS (
    SELECT e.id, e.org_id, e.name, e.kind, e.paid_until, g.name AS org_name
    FROM app.events e JOIN app.organizations g ON g.id = e.org_id
    WHERE e.paid_until + app.grace(e.kind) > now()
  ), months AS (
    SELECT generate_series(date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta') - interval '5 months',
      date_trunc('month', now() AT TIME ZONE 'Asia/Jakarta'), interval '1 month') AS month
  ), revenue AS (
    SELECT m.month, coalesce(sum(o.price), 0) AS total FROM months m
    LEFT JOIN app.orders o ON o.status = 'active'
      AND date_trunc('month', o.decided_at AT TIME ZONE 'Asia/Jakarta') = m.month
    GROUP BY m.month
  ), attention AS (
    SELECT 'order' AS kind, o.org_id, g.name AS org_name,
      o.plan_name || ' untuk ' || e.name AS subject, o.requested_at AS at, 1 AS rank
    FROM app.orders o JOIN app.events e ON e.id = o.event_id JOIN app.organizations g ON g.id = o.org_id
    WHERE o.status = 'requested'
    UNION ALL
    SELECT 'expiring', p.org_id, p.org_name, p.name, p.paid_until, 2 FROM paid p
    WHERE p.kind = 'booth' AND p.paid_until < now() + interval '7 days'
    UNION ALL
    SELECT 'offline', p.org_id, p.org_name, b.name, b.last_seen_at, 3
    FROM app.booths b JOIN paid p ON p.id = b.current_event_id
    WHERE b.revoked_at IS NULL AND p.kind = 'booth' AND b.last_seen_at < now() - interval '24 hours'
  )
  SELECT jsonb_build_object(
    'customers', (SELECT count(*) FROM app.organizations),
    'activeCustomers', (SELECT count(DISTINCT p.org_id) FROM paid p),
    'pendingOrders', (SELECT count(*) FROM app.orders o WHERE o.status = 'requested'),
    'revenueThisMonth', (SELECT r.total FROM revenue r ORDER BY r.month DESC LIMIT 1),
    'revenueByMonth', (SELECT jsonb_agg(jsonb_build_object('month', to_char(r.month, 'YYYY-MM'),
      'total', r.total) ORDER BY r.month) FROM revenue r),
    'boothsOnline', (SELECT count(*) FROM app.booths b
      WHERE b.revoked_at IS NULL AND b.last_seen_at > now() - interval '3 minutes'),
    'boothsTotal', (SELECT count(*) FROM app.booths b
      WHERE b.revoked_at IS NULL AND b.last_seen_at > now() - interval '30 days'),
    'sessionsToday', (SELECT count(*) FROM app.photo_sessions s WHERE s.captured_at >=
      date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'),
    'attention', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', x.kind,
      'organizationId', x.org_id, 'organizationName', x.org_name, 'subject', x.subject, 'at', x.at)
      ORDER BY x.rank, x.at), '[]') FROM (SELECT * FROM attention ORDER BY rank, at LIMIT 20) x)
  ) WHERE app.is_platform_admin(p_admin)
$$;
--> statement-breakpoint
-- Sama seperti sebelumnya, ditambah: booth tetap tanpa waktu selesai dan batas jumlah laptop.
CREATE OR REPLACE FUNCTION app.pair_booth(
  p_code bytea, p_token bytea, p_token_expires timestamptz,
  p_new_booth uuid, p_current_booth uuid, p_audit uuid
) RETURNS TABLE (paired_org uuid, paired_booth uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_code app.pairing_codes%ROWTYPE;
  v_event app.events%ROWTYPE;
  v_booth uuid;
BEGIN
  SELECT * INTO v_code FROM app.pairing_codes c
  WHERE c.code_hash = p_code AND c.used_at IS NULL AND c.expires_at > now() FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  -- Dikunci, supaya dua laptop yang dihubungkan bersamaan tidak melewati batas.
  SELECT * INTO v_event FROM app.events e
  WHERE e.id = v_code.event_id AND e.status IN ('published', 'live')
    AND (e.ends_at IS NULL OR e.ends_at > now()) FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  -- Laptop yang sama boleh dihubungkan lagi. Kodenya tidak terpakai bila ditolak.
  IF (SELECT count(*) FROM app.booths b WHERE b.current_event_id = v_event.id
      AND b.revoked_at IS NULL AND b.id IS DISTINCT FROM p_current_booth) >= v_event.max_devices THEN
    RETURN QUERY SELECT v_code.org_id, NULL::uuid; RETURN;
  END IF;
  UPDATE app.events e SET status = 'live' WHERE e.id = v_event.id;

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
REVOKE ALL ON FUNCTION app.grace(text), app.protect_order(), app.follow_event_start(),
  app.extend_retention(uuid),
  app.activate_order(uuid, uuid, text, uuid),
  app.reject_order(uuid, uuid, text, uuid),
  app.adjust_plan(uuid, uuid, text, timestamptz, int, timestamptz, text, uuid),
  app.set_suspension(uuid, uuid, boolean, text, uuid),
  app.save_plan(uuid, text, text, int, int, int, boolean),
  app.admin_orders(uuid, uuid, boolean),
  app.admin_customers(uuid, uuid, text),
  app.admin_customer(uuid, uuid),
  app.admin_summary(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.activate_order(uuid, uuid, text, uuid),
  app.reject_order(uuid, uuid, text, uuid),
  app.adjust_plan(uuid, uuid, text, timestamptz, int, timestamptz, text, uuid),
  app.set_suspension(uuid, uuid, boolean, text, uuid),
  app.save_plan(uuid, text, text, int, int, int, boolean),
  app.admin_orders(uuid, uuid, boolean),
  app.admin_customers(uuid, uuid, text),
  app.admin_customer(uuid, uuid),
  app.admin_summary(uuid) TO app_api;
