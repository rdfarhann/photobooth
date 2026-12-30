ALTER TABLE "app"."deletion_requests" DROP CONSTRAINT "deletion_requests_by";--> statement-breakpoint
ALTER TABLE "app"."deletion_requests" ADD COLUMN "files_deleted_at" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "app"."deletion_requests" ADD CONSTRAINT "deletion_requests_by" CHECK ("app"."deletion_requests"."requested_by" in ('guest', 'operator', 'retention'));