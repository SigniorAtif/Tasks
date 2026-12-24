-- ADR v0.3b: a series can sit in no group, with a colour of its own, and can
-- happen just once. Nothing stored has to change: every row so far is in a
-- group and repeats, which the new checks allow.
ALTER TABLE "series" DROP CONSTRAINT "series_rule_freq";--> statement-breakpoint
ALTER TABLE "series" DROP CONSTRAINT "series_rule_interval";--> statement-breakpoint
ALTER TABLE "series" ALTER COLUMN "group_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "series" ADD COLUMN "color_token" text;--> statement-breakpoint
ALTER TABLE "series" ADD CONSTRAINT "series_once_dates" CHECK ("series"."rule"->>'freq' <> 'once' or "series"."until_date" is not distinct from "series"."start_date");--> statement-breakpoint
ALTER TABLE "series" ADD CONSTRAINT "series_color_token" CHECK ("series"."color_token" is null or "series"."color_token" in ('blue', 'sky', 'teal', 'green', 'lime', 'amber', 'orange', 'red', 'pink', 'violet'));--> statement-breakpoint
ALTER TABLE "series" ADD CONSTRAINT "series_no_group_color" CHECK ("series"."group_id" is not null or "series"."color_token" is not null);--> statement-breakpoint
ALTER TABLE "series" ADD CONSTRAINT "series_rule_freq" CHECK ("series"."rule"->>'freq' in ('once', 'daily', 'weekly'));--> statement-breakpoint
ALTER TABLE "series" ADD CONSTRAINT "series_rule_interval" CHECK ("series"."rule"->>'freq' = 'once' or jsonb_typeof("series"."rule"->'interval') = 'number');