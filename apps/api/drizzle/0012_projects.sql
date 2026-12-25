CREATE TABLE "project" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color_token" text DEFAULT 'blue' NOT NULL,
	"sort_key" text collate "C" NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "project_name_length" CHECK (char_length("project"."name") between 1 and 80),
	CONSTRAINT "project_color_token" CHECK ("project"."color_token" in ('blue', 'sky', 'teal', 'green', 'lime', 'amber', 'orange', 'red', 'pink', 'violet'))
);
--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "project_id" uuid;--> statement-breakpoint
ALTER TABLE "project" ADD CONSTRAINT "project_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_active_name_unique" ON "project" USING btree ("user_id",lower("name")) WHERE "project"."archived_at" is null;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_project_fk" FOREIGN KEY ("user_id","project_id") REFERENCES "public"."project"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_user_id_project_id_idx" ON "task" USING btree ("user_id","project_id");--> statement-breakpoint

-- Written by hand: row-level security as in 0002.
GRANT SELECT, INSERT, UPDATE, DELETE ON "project" TO tasks_app;--> statement-breakpoint
ALTER TABLE "project" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "project" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY project_owner ON "project"
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());
