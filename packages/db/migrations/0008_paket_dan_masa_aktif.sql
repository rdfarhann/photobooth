CREATE TABLE "app"."orders" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"plan_id" text NOT NULL,
	"plan_name" text NOT NULL,
	"price" integer NOT NULL,
	"days" integer NOT NULL,
	"devices" integer NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp (3) with time zone,
	"payment_reference" text,
	"note" text,
	"starts_at" timestamp (3) with time zone,
	"ends_at" timestamp (3) with time zone,
	CONSTRAINT "orders_status" CHECK ("app"."orders"."status" in ('requested', 'active', 'rejected')),
	CONSTRAINT "orders_decided" CHECK (("app"."orders"."status" = 'requested') = ("app"."orders"."decided_at" is null)),
	CONSTRAINT "orders_active" CHECK ("app"."orders"."status" <> 'active' or ("app"."orders"."payment_reference" is not null and "app"."orders"."ends_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "app"."orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "app"."plans" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"price" integer NOT NULL,
	"days" integer NOT NULL,
	"devices" integer NOT NULL,
	"offered" boolean NOT NULL,
	"sort_order" integer NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp (3) with time zone,
	CONSTRAINT "plans_kind" CHECK ("app"."plans"."kind" in ('event', 'booth', 'any')),
	CONSTRAINT "plans_numbers" CHECK ("app"."plans"."price" >= 0 and "app"."plans"."days" > 0 and "app"."plans"."devices" > 0)
);
--> statement-breakpoint
ALTER TABLE "app"."plans" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."events" ALTER COLUMN "ends_at" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."audit_logs" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "app"."events" ADD COLUMN "kind" text DEFAULT 'event' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."events" ADD COLUMN "photo_again" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."events" ADD COLUMN "plan_id" text;--> statement-breakpoint
ALTER TABLE "app"."events" ADD COLUMN "paid_from" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "app"."events" ADD COLUMN "paid_until" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "app"."events" ADD COLUMN "max_devices" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."organizations" ADD COLUMN "suspended_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "app"."organizations" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
ALTER TABLE "app"."orders" ADD CONSTRAINT "orders_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."orders" ADD CONSTRAINT "orders_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "app"."plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "app"."orders" ADD CONSTRAINT "orders_event" FOREIGN KEY ("event_id","org_id") REFERENCES "app"."events"("id","org_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "orders_org_id_requested_at_index" ON "app"."orders" USING btree ("org_id","requested_at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "orders_one_open" ON "app"."orders" USING btree ("event_id") WHERE "app"."orders"."status" = 'requested';--> statement-breakpoint
CREATE INDEX "orders_decided_at_index" ON "app"."orders" USING btree ("decided_at") WHERE "app"."orders"."status" = 'active';--> statement-breakpoint
ALTER TABLE "app"."events" ADD CONSTRAINT "events_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "app"."plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Harga perkenalan. Bisa diubah dari dashboard pemilik.
INSERT INTO app.plans (id, name, kind, price, days, devices, offered, sort_order) VALUES
  ('event-3', 'Event Pass 3 hari', 'event', 79000, 3, 1, true, 1),
  ('event-7', 'Event Pass 7 hari', 'event', 129000, 7, 1, true, 2),
  ('monthly', 'Photobox Bulanan', 'booth', 199000, 30, 1, true, 3),
  ('yearly', 'Photobox Tahunan', 'booth', 1990000, 365, 1, true, 4),
  ('custom', 'Custom', 'any', 0, 30, 1, false, 5);--> statement-breakpoint
-- Event berbayar dari versi sebelumnya mendapat masa aktif sampai eventnya selesai.
UPDATE app.events SET plan_id = 'event-7', paid_from = starts_at,
  paid_until = greatest(ends_at, starts_at + interval '7 days') WHERE tier = 'paid';--> statement-breakpoint
UPDATE app.events SET retention_days = 30 WHERE retention_days > 30;--> statement-breakpoint
-- Booth yang sudah terhubung tidak terputus oleh batas perangkat yang baru.
UPDATE app.events e SET max_devices = b.total FROM (
  SELECT current_event_id, count(*)::int AS total FROM app.booths
  WHERE revoked_at IS NULL AND current_event_id IS NOT NULL GROUP BY current_event_id
) b WHERE b.current_event_id = e.id AND b.total > 1;--> statement-breakpoint
ALTER TABLE "app"."events" ADD CONSTRAINT "events_kind" CHECK ("app"."events"."kind" in ('event', 'booth'));--> statement-breakpoint
ALTER TABLE "app"."events" ADD CONSTRAINT "events_no_end" CHECK (("app"."events"."kind" = 'booth') = ("app"."events"."ends_at" is null));--> statement-breakpoint
ALTER TABLE "app"."events" ADD CONSTRAINT "events_paid" CHECK (("app"."events"."tier" = 'paid') = ("app"."events"."paid_from" is not null) and ("app"."events"."paid_from" is null) = ("app"."events"."paid_until" is null) and "app"."events"."paid_until" > "app"."events"."paid_from");--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."orders" AS PERMISSIVE FOR ALL TO public USING ("app"."orders"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."orders"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "insert_request" ON "app"."orders" AS RESTRICTIVE FOR INSERT TO public WITH CHECK ("app"."orders"."status" = 'requested');--> statement-breakpoint
CREATE POLICY "read_all" ON "app"."plans" AS PERMISSIVE FOR SELECT TO public USING (true);--> statement-breakpoint
ALTER POLICY "insert_free" ON "app"."events" TO public WITH CHECK ("app"."events"."tier" = 'free' and "app"."events"."paid_until" is null and "app"."events"."plan_id" is null and "app"."events"."max_devices" = 1);