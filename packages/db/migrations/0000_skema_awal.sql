CREATE SCHEMA "app";
--> statement-breakpoint
CREATE TABLE "app"."activations" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"activated_by" uuid,
	"activated_at" timestamp (3) with time zone,
	"payment_reference" text,
	CONSTRAINT "activations_complete" CHECK (("app"."activations"."activated_at" is null) = ("app"."activations"."activated_by" is null) and ("app"."activations"."activated_at" is null) = ("app"."activations"."payment_reference" is null))
);
--> statement-breakpoint
ALTER TABLE "app"."activations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."audit_logs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"target_id" uuid,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app"."audit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."booths" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"current_event_id" uuid,
	"name" text NOT NULL,
	"device_token_hash" "bytea",
	"last_seen_at" timestamp (3) with time zone,
	"health" jsonb,
	"revoked_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "booths_device_token_hash_unique" UNIQUE("device_token_hash"),
	CONSTRAINT "booths_id_org_id_unique" UNIQUE("id","org_id")
);
--> statement-breakpoint
ALTER TABLE "app"."booths" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."deletion_requests" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"requested_by" text NOT NULL,
	"reason" text,
	"requested_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp (3) with time zone,
	CONSTRAINT "deletion_requests_by" CHECK ("app"."deletion_requests"."requested_by" in ('guest', 'operator'))
);
--> statement-breakpoint
ALTER TABLE "app"."deletion_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."event_booths" (
	"org_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"booth_id" uuid NOT NULL,
	"connected_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "event_booths_event_id_booth_id_pk" PRIMARY KEY("event_id","booth_id")
);
--> statement-breakpoint
ALTER TABLE "app"."event_booths" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."event_templates" (
	"org_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"sort_order" integer NOT NULL,
	CONSTRAINT "event_templates_event_id_template_id_pk" PRIMARY KEY("event_id","template_id")
);
--> statement-breakpoint
ALTER TABLE "app"."event_templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"tier" text DEFAULT 'free' NOT NULL,
	"starts_at" timestamp (3) with time zone NOT NULL,
	"ends_at" timestamp (3) with time zone NOT NULL,
	"timezone" text NOT NULL,
	"retention_days" integer NOT NULL,
	"max_retakes" integer NOT NULL,
	"share_raw_photos" boolean NOT NULL,
	"branding" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "events_id_org_id_unique" UNIQUE("id","org_id"),
	CONSTRAINT "events_status" CHECK ("app"."events"."status" in ('draft', 'published', 'live', 'ended', 'archived')),
	CONSTRAINT "events_tier" CHECK ("app"."events"."tier" in ('free', 'paid')),
	CONSTRAINT "events_time" CHECK ("app"."events"."ends_at" > "app"."events"."starts_at"),
	CONSTRAINT "events_retention" CHECK ("app"."events"."retention_days" between 1 and 90),
	CONSTRAINT "events_retakes" CHECK ("app"."events"."max_retakes" between 0 and 5)
);
--> statement-breakpoint
ALTER TABLE "app"."events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."frames" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"storage_key" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"status" text DEFAULT 'uploading' NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "frames_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "frames_id_org_id_unique" UNIQUE("id","org_id"),
	CONSTRAINT "frames_status" CHECK ("app"."frames"."status" in ('uploading', 'ready'))
);
--> statement-breakpoint
ALTER TABLE "app"."frames" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."galleries" (
	"event_id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"slug" text NOT NULL,
	"visibility" text DEFAULT 'private' NOT NULL,
	"passcode_hash" text,
	CONSTRAINT "galleries_slug_unique" UNIQUE("slug"),
	CONSTRAINT "galleries_visibility" CHECK ("app"."galleries"."visibility" in ('private', 'link', 'passcode')),
	CONSTRAINT "galleries_passcode" CHECK ("app"."galleries"."visibility" <> 'passcode' or "app"."galleries"."passcode_hash" is not null)
);
--> statement-breakpoint
ALTER TABLE "app"."galleries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."org_members" (
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "org_members_org_id_user_id_pk" PRIMARY KEY("org_id","user_id"),
	CONSTRAINT "org_members_role" CHECK ("app"."org_members"."role" in ('owner', 'admin', 'staff'))
);
--> statement-breakpoint
ALTER TABLE "app"."org_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."organizations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
ALTER TABLE "app"."organizations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."pairing_codes" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"booth_name" text NOT NULL,
	"code_hash" "bytea" NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"used_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pairing_codes_code_hash_unique" UNIQUE("code_hash")
);
--> statement-breakpoint
ALTER TABLE "app"."pairing_codes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."photo_layouts" (
	"id" text PRIMARY KEY NOT NULL,
	"version" integer NOT NULL,
	"name" text NOT NULL,
	"canvas" jsonb NOT NULL,
	"slots" jsonb NOT NULL,
	"sort_order" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app"."photo_layouts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."photo_sessions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"booth_id" uuid NOT NULL,
	"template_id" uuid NOT NULL,
	"template_version" integer NOT NULL,
	"status" text DEFAULT 'uploading' NOT NULL,
	"consent_version" text NOT NULL,
	"gallery_opt_in" boolean NOT NULL,
	"captured_at" timestamp (3) with time zone NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "photo_sessions_id_org_id_unique" UNIQUE("id","org_id"),
	CONSTRAINT "photo_sessions_status" CHECK ("app"."photo_sessions"."status" in ('uploading', 'ready', 'deleting', 'deleted'))
);
--> statement-breakpoint
ALTER TABLE "app"."photo_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."photos" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"slot_index" integer,
	"storage_key" text NOT NULL,
	"content_type" text NOT NULL,
	"bytes" integer NOT NULL,
	"uploaded_at" timestamp (3) with time zone,
	CONSTRAINT "photos_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "photos_session_id_kind_slot_index_unique" UNIQUE NULLS NOT DISTINCT("session_id","kind","slot_index"),
	CONSTRAINT "photos_kind" CHECK ("app"."photos"."kind" in ('raw', 'strip', 'web', 'thumb')),
	CONSTRAINT "photos_slot" CHECK (("app"."photos"."kind" = 'raw') = ("app"."photos"."slot_index" is not null))
);
--> statement-breakpoint
ALTER TABLE "app"."photos" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."platform_admins" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app"."platform_admins" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."qr_access" (
	"token_hash" "bytea" PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"revoked_at" timestamp (3) with time zone
);
--> statement-breakpoint
ALTER TABLE "app"."qr_access" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."templates" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"layout_id" text NOT NULL,
	"frame_id" uuid,
	"name" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"texts" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "templates_id_org_id_unique" UNIQUE("id","org_id")
);
--> statement-breakpoint
ALTER TABLE "app"."templates" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."activations" ADD CONSTRAINT "activations_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."activations" ADD CONSTRAINT "activations_event" FOREIGN KEY ("event_id","org_id") REFERENCES "app"."events"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."audit_logs" ADD CONSTRAINT "audit_logs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."booths" ADD CONSTRAINT "booths_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."booths" ADD CONSTRAINT "booths_current_event" FOREIGN KEY ("current_event_id","id") REFERENCES "app"."event_booths"("event_id","booth_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."deletion_requests" ADD CONSTRAINT "deletion_requests_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."deletion_requests" ADD CONSTRAINT "deletion_requests_session" FOREIGN KEY ("session_id","org_id") REFERENCES "app"."photo_sessions"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."event_booths" ADD CONSTRAINT "event_booths_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."event_booths" ADD CONSTRAINT "event_booths_event" FOREIGN KEY ("event_id","org_id") REFERENCES "app"."events"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."event_booths" ADD CONSTRAINT "event_booths_booth" FOREIGN KEY ("booth_id","org_id") REFERENCES "app"."booths"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."event_templates" ADD CONSTRAINT "event_templates_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."event_templates" ADD CONSTRAINT "event_templates_event" FOREIGN KEY ("event_id","org_id") REFERENCES "app"."events"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."event_templates" ADD CONSTRAINT "event_templates_template" FOREIGN KEY ("template_id","org_id") REFERENCES "app"."templates"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."events" ADD CONSTRAINT "events_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."frames" ADD CONSTRAINT "frames_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."galleries" ADD CONSTRAINT "galleries_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."galleries" ADD CONSTRAINT "galleries_event" FOREIGN KEY ("event_id","org_id") REFERENCES "app"."events"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."org_members" ADD CONSTRAINT "org_members_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."pairing_codes" ADD CONSTRAINT "pairing_codes_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."pairing_codes" ADD CONSTRAINT "pairing_codes_event" FOREIGN KEY ("event_id","org_id") REFERENCES "app"."events"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."photo_sessions" ADD CONSTRAINT "photo_sessions_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."photo_sessions" ADD CONSTRAINT "photo_sessions_event" FOREIGN KEY ("event_id","org_id") REFERENCES "app"."events"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."photo_sessions" ADD CONSTRAINT "photo_sessions_event_booth" FOREIGN KEY ("event_id","booth_id") REFERENCES "app"."event_booths"("event_id","booth_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."photo_sessions" ADD CONSTRAINT "photo_sessions_template" FOREIGN KEY ("template_id","org_id") REFERENCES "app"."templates"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."photos" ADD CONSTRAINT "photos_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."photos" ADD CONSTRAINT "photos_session" FOREIGN KEY ("session_id","org_id") REFERENCES "app"."photo_sessions"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."qr_access" ADD CONSTRAINT "qr_access_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."qr_access" ADD CONSTRAINT "qr_access_session" FOREIGN KEY ("session_id","org_id") REFERENCES "app"."photo_sessions"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."templates" ADD CONSTRAINT "templates_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."templates" ADD CONSTRAINT "templates_layout_id_photo_layouts_id_fk" FOREIGN KEY ("layout_id") REFERENCES "app"."photo_layouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."templates" ADD CONSTRAINT "templates_frame" FOREIGN KEY ("frame_id","org_id") REFERENCES "app"."frames"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_org_id_created_at_index" ON "app"."audit_logs" USING btree ("org_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "booths_org_id_last_seen_at_index" ON "app"."booths" USING btree ("org_id","last_seen_at");--> statement-breakpoint
CREATE INDEX "deletion_requests_requested_at_index" ON "app"."deletion_requests" USING btree ("requested_at") WHERE "app"."deletion_requests"."completed_at" is null;--> statement-breakpoint
CREATE INDEX "event_booths_booth_id_index" ON "app"."event_booths" USING btree ("booth_id");--> statement-breakpoint
CREATE INDEX "event_templates_template_id_index" ON "app"."event_templates" USING btree ("template_id");--> statement-breakpoint
CREATE INDEX "events_org_id_starts_at_id_index" ON "app"."events" USING btree ("org_id","starts_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "frames_org_id_index" ON "app"."frames" USING btree ("org_id");--> statement-breakpoint
CREATE INDEX "org_members_user_id_index" ON "app"."org_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "pairing_codes_event_id_index" ON "app"."pairing_codes" USING btree ("event_id");--> statement-breakpoint
CREATE INDEX "photo_sessions_event_id_captured_at_id_index" ON "app"."photo_sessions" USING btree ("event_id","captured_at" DESC NULLS LAST,"id" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "photo_sessions_expires_at_index" ON "app"."photo_sessions" USING btree ("expires_at") WHERE "app"."photo_sessions"."status" <> 'deleted';--> statement-breakpoint
CREATE INDEX "qr_access_session_id_index" ON "app"."qr_access" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "templates_org_id_created_at_index" ON "app"."templates" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE INDEX "templates_frame_id_index" ON "app"."templates" USING btree ("frame_id");--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."activations" AS PERMISSIVE FOR ALL TO public USING ("app"."activations"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."activations"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "insert_request" ON "app"."activations" AS RESTRICTIVE FOR INSERT TO public WITH CHECK ("app"."activations"."activated_at" is null);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."audit_logs" AS PERMISSIVE FOR ALL TO public USING ("app"."audit_logs"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."audit_logs"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."booths" AS PERMISSIVE FOR ALL TO public USING ("app"."booths"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."booths"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."deletion_requests" AS PERMISSIVE FOR ALL TO public USING ("app"."deletion_requests"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."deletion_requests"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."event_booths" AS PERMISSIVE FOR ALL TO public USING ("app"."event_booths"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."event_booths"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."event_templates" AS PERMISSIVE FOR ALL TO public USING ("app"."event_templates"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."event_templates"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."events" AS PERMISSIVE FOR ALL TO public USING ("app"."events"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."events"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "insert_free" ON "app"."events" AS RESTRICTIVE FOR INSERT TO public WITH CHECK ("app"."events"."tier" = 'free');--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."frames" AS PERMISSIVE FOR ALL TO public USING ("app"."frames"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."frames"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."galleries" AS PERMISSIVE FOR ALL TO public USING ("app"."galleries"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."galleries"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."org_members" AS PERMISSIVE FOR ALL TO public USING ("app"."org_members"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."org_members"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."organizations" AS PERMISSIVE FOR ALL TO public USING ("app"."organizations"."id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."organizations"."id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."pairing_codes" AS PERMISSIVE FOR ALL TO public USING ("app"."pairing_codes"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."pairing_codes"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "read_all" ON "app"."photo_layouts" AS PERMISSIVE FOR SELECT TO public USING (true);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."photo_sessions" AS PERMISSIVE FOR ALL TO public USING ("app"."photo_sessions"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."photo_sessions"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."photos" AS PERMISSIVE FOR ALL TO public USING ("app"."photos"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."photos"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."qr_access" AS PERMISSIVE FOR ALL TO public USING ("app"."qr_access"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."qr_access"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."templates" AS PERMISSIVE FOR ALL TO public USING ("app"."templates"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."templates"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);