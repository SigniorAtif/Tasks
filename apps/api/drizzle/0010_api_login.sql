-- The API's own login (written by hand). Until now the API connected as the database's
-- owner, which in the Postgres image is a superuser: row-level security guarded against a
-- forgotten WHERE, but any SQL that got through could drop tables or skip the policies.
--
-- `tasks_api` owns nothing. It uses the sign-in tables directly, and reaches the calendar
-- tables only by switching to `tasks_app` for one transaction (`withUser`).
--
-- It can't log in yet: a password doesn't belong in git. The migrate script sets it from
-- DATABASE_URL (apps/api/src/db/api-login.ts).
DO $$
BEGIN
  CREATE ROLE tasks_api;
EXCEPTION
  -- Roles belong to the whole server: another database on it may have made this one.
  WHEN duplicate_object OR unique_violation THEN NULL;
END
$$;
--> statement-breakpoint
-- SET: it may switch to tasks_app. No INHERIT: until it does, it has none of its rights, so
-- a calendar query outside `withUser` is refused rather than quietly empty.
GRANT tasks_app TO tasks_api WITH SET TRUE, INHERIT FALSE;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO tasks_api;
--> statement-breakpoint
-- A new table the API reads outside `withUser` needs its own GRANT here.
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_user, auth_session, auth_account, auth_verification, profile TO tasks_api;
