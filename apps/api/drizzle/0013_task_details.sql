DROP INDEX "project_active_name_unique";--> statement-breakpoint
ALTER TABLE "project" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "due_date" date;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "estimate_minutes" integer;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "project_active_name_unique" ON "project" USING btree ("user_id",lower("name")) WHERE "project"."archived_at" is null and "project"."deleted_at" is null;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_notes_length" CHECK (char_length("task"."notes") between 1 and 5000);--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_estimate_minutes" CHECK ("task"."estimate_minutes" between 1 and 10000);