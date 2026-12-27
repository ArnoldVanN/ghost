ALTER TYPE "public"."issue_event_type" ADD VALUE 'pinned';--> statement-breakpoint
ALTER TYPE "public"."issue_event_type" ADD VALUE 'unpinned';--> statement-breakpoint
CREATE TABLE "issue_pin" (
	"issue_id" text PRIMARY KEY NOT NULL,
	"position" integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE "issue_pin" ADD CONSTRAINT "issue_pin_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE cascade ON UPDATE no action;