ALTER TABLE "app"."events" ADD COLUMN "session_limit" text DEFAULT 'retakes' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."events" ADD COLUMN "session_minutes" integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."events" ADD CONSTRAINT "events_session_limit" CHECK ("app"."events"."session_limit" in ('time', 'retakes', 'free'));--> statement-breakpoint
ALTER TABLE "app"."events" ADD CONSTRAINT "events_session_minutes" CHECK ("app"."events"."session_minutes" between 1 and 30);--> statement-breakpoint
GRANT UPDATE (session_limit, session_minutes) ON app.events TO app_api;
