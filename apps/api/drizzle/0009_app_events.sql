CREATE TABLE "app_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"props" jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT "app_events_name" CHECK ("app_events"."name" in ('open', 'cancel', 'restore', 'swap', 'days_off', 'report'))
);
--> statement-breakpoint
ALTER TABLE "app_events" ADD CONSTRAINT "app_events_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "app_events_user_id_at_idx" ON "app_events" USING btree ("user_id","at");--> statement-breakpoint

-- Written by hand. What the app counts for its own exit check (D-096). Rows are only ever
-- added: `tasks_app` gets no UPDATE or DELETE. Row-level security as in 0002.
GRANT SELECT, INSERT ON "app_events" TO tasks_app;--> statement-breakpoint
ALTER TABLE "app_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "app_events" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY app_events_owner ON "app_events"
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());
