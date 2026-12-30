GRANT INSERT ON app.frames TO app_api;
--> statement-breakpoint
GRANT UPDATE (status) ON app.frames TO app_api;
--> statement-breakpoint
GRANT UPDATE (uploaded_at) ON app.photos TO app_api;
--> statement-breakpoint
GRANT UPDATE (visibility, passcode_hash) ON app.galleries TO app_api;
--> statement-breakpoint
-- Pengunjung membuka galeri sebelum organisasinya diketahui.
CREATE FUNCTION app.resolve_gallery(p_slug text)
RETURNS TABLE (org_id uuid, event_id uuid, passcode_hash text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT g.org_id, g.event_id, CASE WHEN g.visibility = 'passcode' THEN g.passcode_hash END
  FROM app.galleries g WHERE g.slug = p_slug AND g.visibility <> 'private'
$$;
--> statement-breakpoint
-- Dipanggil job berkala, lintas organisasi. Menandai sesi yang masa simpannya habis, lalu
-- mengembalikan file yang harus dihapus. Aman dijalankan bersamaan atau diulang.
CREATE FUNCTION app.claim_cleanup(p_limit integer)
RETURNS TABLE (session_id uuid, storage_keys text[])
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  WITH expired AS (
    UPDATE app.photo_sessions s SET status = 'deleting'
    WHERE s.id IN (
      SELECT x.id FROM app.photo_sessions x
      WHERE x.expires_at <= now() AND x.status IN ('uploading', 'ready')
      ORDER BY x.expires_at LIMIT 500 FOR UPDATE SKIP LOCKED
    )
    RETURNING s.id, s.org_id
  )
  INSERT INTO app.deletion_requests (session_id, org_id, requested_by)
  SELECT e.id, e.org_id, 'retention' FROM expired e ON CONFLICT DO NOTHING;

  RETURN QUERY
  SELECT d.session_id, coalesce(array_agg(p.storage_key) FILTER (WHERE p.id IS NOT NULL), '{}')
  FROM app.deletion_requests d
  LEFT JOIN app.photos p ON p.session_id = d.session_id
  WHERE d.completed_at IS NULL
    AND (d.files_deleted_at IS NULL OR d.files_deleted_at < now() - interval '20 minutes')
  GROUP BY d.session_id, d.requested_at
  ORDER BY d.requested_at LIMIT p_limit;
END $$;
--> statement-breakpoint
-- Panggilan pertama mencatat waktunya. Panggilan kedua, minimal 20 menit kemudian, menutup
-- permintaan. Baris sesinya tetap ada tanpa foto, supaya hitungan sesi event tidak berubah.
CREATE FUNCTION app.finish_cleanup(p_session uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE app.deletion_requests d SET files_deleted_at = now()
  WHERE d.session_id = p_session AND d.files_deleted_at IS NULL;
  IF FOUND THEN RETURN; END IF;

  UPDATE app.deletion_requests d SET completed_at = now()
  WHERE d.session_id = p_session AND d.completed_at IS NULL
    AND d.files_deleted_at < now() - interval '20 minutes';
  IF NOT FOUND THEN RETURN; END IF;
  DELETE FROM app.photos p WHERE p.session_id = p_session;
  DELETE FROM app.qr_access q WHERE q.session_id = p_session;
  UPDATE app.photo_sessions s SET status = 'deleted' WHERE s.id = p_session;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.resolve_gallery(text), app.claim_cleanup(integer),
  app.finish_cleanup(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.resolve_gallery(text), app.claim_cleanup(integer),
  app.finish_cleanup(uuid) TO app_api;
