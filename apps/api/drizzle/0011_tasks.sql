CREATE TABLE "task" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"ref" integer NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"closed_at" timestamp with time zone,
	"sort_key" text collate "C" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_user_id_id_unique" UNIQUE("user_id","id"),
	CONSTRAINT "task_user_id_ref_unique" UNIQUE("user_id","ref"),
	CONSTRAINT "task_title_length" CHECK (char_length("task"."title") between 1 and 300),
	CONSTRAINT "task_status" CHECK ("task"."status" in ('open', 'done', 'dropped')),
	CONSTRAINT "task_closed_at" CHECK (("task"."status" = 'open') = ("task"."closed_at" is null))
);
--> statement-breakpoint
CREATE TABLE "task_counter" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"last_ref" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_counter" ADD CONSTRAINT "task_counter_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Written by hand: row-level security as in 0002. `tasks_app` can't delete a counter, so a
-- number can't be used twice.
GRANT SELECT, INSERT, UPDATE, DELETE ON "task" TO tasks_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "task_counter" TO tasks_app;--> statement-breakpoint
ALTER TABLE "task" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY task_owner ON "task"
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());--> statement-breakpoint
ALTER TABLE "task_counter" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_counter" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY task_counter_owner ON "task_counter"
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());
