CREATE TABLE "checklist_item" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"task_id" uuid NOT NULL,
	"text" text NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "checklist_item_text_length" CHECK (char_length("checklist_item"."text") between 1 and 300)
);
--> statement-breakpoint
ALTER TABLE "checklist_item" ADD CONSTRAINT "checklist_item_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "checklist_item" ADD CONSTRAINT "checklist_item_task_fk" FOREIGN KEY ("user_id","task_id") REFERENCES "public"."task"("user_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "checklist_item_user_id_task_id_idx" ON "checklist_item" USING btree ("user_id","task_id");--> statement-breakpoint

-- Written by hand: row-level security as in 0002.
GRANT SELECT, INSERT, UPDATE, DELETE ON "checklist_item" TO tasks_app;--> statement-breakpoint
ALTER TABLE "checklist_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "checklist_item" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY checklist_item_owner ON "checklist_item"
  USING (user_id = app_current_user_id())
  WITH CHECK (user_id = app_current_user_id());
