-- Holidays and "I'm away" days (D-026, ADR v0.3b): one row per day.
CREATE TABLE "day_exception" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"day" date NOT NULL,
	"effect" text NOT NULL,
	"label" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "day_exception_user_id_batch_id_day_unique" UNIQUE("user_id","batch_id","day"),
	CONSTRAINT "day_exception_effect" CHECK ("day_exception"."effect" in ('not_held', 'skipped')),
	CONSTRAINT "day_exception_label_length" CHECK (char_length("day_exception"."label") between 1 and 60)
);
--> statement-breakpoint
ALTER TABLE "day_exception" ADD CONSTRAINT "day_exception_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "day_exception_user_id_day_idx" ON "day_exception" USING btree ("user_id","day");--> statement-breakpoint

-- The rest is written by hand. Row-level security, as in 0002: `tasks_app` sees and
-- writes only the signed-in user's rows.
GRANT SELECT, INSERT, UPDATE, DELETE ON "day_exception" TO tasks_app;--> statement-breakpoint
ALTER TABLE "day_exception" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "day_exception" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY day_exception_owner ON "day_exception"
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint
-- No form ever set this: every group got the default, also those that aren't classes.
-- A holiday calls off lectures, not a run. The others keep theirs: a timetable file can set it.
UPDATE "schedule_group" SET "observes_holidays" = false WHERE NOT "attendance";
