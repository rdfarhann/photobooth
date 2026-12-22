CREATE TABLE "app"."invitations" (
	"id" uuid PRIMARY KEY NOT NULL,
	"org_id" uuid NOT NULL,
	"email" text NOT NULL,
	"role" text NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"invited_by" uuid NOT NULL,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"accepted_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "invitations_role" CHECK ("app"."invitations"."role" in ('admin', 'staff'))
);
--> statement-breakpoint
ALTER TABLE "app"."invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app"."booths" ADD COLUMN "device_token_expires_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "app"."org_members" ADD COLUMN "email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."invitations" ADD CONSTRAINT "invitations_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "app"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "invitations_org_id_created_at_index" ON "app"."invitations" USING btree ("org_id","created_at");--> statement-breakpoint
CREATE POLICY "tenant" ON "app"."invitations" AS PERMISSIVE FOR ALL TO public USING ("app"."invitations"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid) WITH CHECK ("app"."invitations"."org_id" = nullif(current_setting('app.org_id', true), '')::uuid);