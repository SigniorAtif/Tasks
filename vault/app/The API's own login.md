# The API's own login

> **Background:** [[Roles and privileges]] · [[Row-level security in our database]] · [[Environment variables and config]]

Row-level security keeps your rows apart from your friend's, but until now it had a hole we knew about. The API logged in to Postgres as `tasks`, the account Docker's image creates, and that account is a superuser. The API gave its power up at the start of each request, by switching to `tasks_app`. Anything that ran without switching, or switched back, had all of it: read every user, drop a table, even run a program on the database's machine.

Now there are two logins. The owner's is used for a few seconds per deploy, to change the schema. The API's, `tasks_api`, can only read and write rows, and it's the only one the running API ever holds.

## Predict first

1. A new route forgets `withUser` and runs `select * from series`. What came back before? What comes back now?
2. The migration creates the `tasks_api` role. Why can't it also set its password?
3. In production you change the API's password in `.env`. What has to happen before the API can log in again, and who does it?
4. You paste the owner's connection string into the API's setting by mistake. When do you find out?
5. Can someone who can run any SQL they like as `tasks_api` still read your friend's classes?

## Files

| File | What it does |
|---|---|
| `apps/api/drizzle/0010_api_login.sql` | Makes the role and grants it what it needs |
| `apps/api/src/db/api-login.ts` | Sets its password (`enableApiLogin`), and spots a login that's too strong (`loginProblem`) |
| `apps/api/src/db/migrate.ts` | Runs the migrations as the owner, then `enableApiLogin` |
| `apps/api/src/main.ts` | In production, refuses to start with a login that's too strong |
| `apps/api/src/db/api-login.test.ts` | Tries what the login must not be able to do |
| `deploy/compose.prod.yaml` | Which container gets which password |

## Three roles

```mermaid
flowchart TB
  owner["tasks<br/>owner, superuser"] -->|"migrations, dumps"| schema["tables and policies"]
  api["tasks_api<br/>can log in"] -->|"directly"| auth["sign-in tables, profile"]
  api -->|"SET LOCAL ROLE,<br/>inside withUser"| app["tasks_app<br/>can't log in"]
  app -->|"row-level security"| cal["calendar tables"]
```

*From `apps/api/drizzle/0010_api_login.sql` (shortened):*
```sql
GRANT tasks_app TO tasks_api WITH SET TRUE, INHERIT FALSE;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO tasks_api;
-- …
GRANT SELECT, INSERT, UPDATE, DELETE ON auth_user, auth_session, auth_account, auth_verification, profile TO tasks_api;
```

What to notice:
- **`SET TRUE, INHERIT FALSE`.** A member of a role normally gets that role's rights all the time (*inherit*). Here it only gets permission to *switch*. So a calendar query outside `withUser` fails with "permission denied for table series". With inherit on, it would run, name no user, and return nothing: a bug that looks like an empty calendar. An error is easier to find.
- **The sign-in tables are granted directly**, because Better Auth reads them to find out who you are, before there's any user to name.
- **A new table gets nothing by itself.** One the API reads outside `withUser` needs its own `GRANT` in its migration. Forget it, and the first test that touches it fails, because the tests use this login too.

## The password isn't in the migration

Migrations are in git, and git is public here. So the migration makes a role that can't log in, and the migrate script opens it afterwards:

*From `apps/api/src/db/api-login.ts` (shortened):*
```ts
  if (await canLogIn(apiUrl)) return;
  const verifier = scramVerifier(decodeURIComponent(password));
  try {
    await owner.query(`alter role ${role} with login password ${escapeLiteral(verifier)}`);
  } catch (error) {
    // …
    if (!(await canLogIn(apiUrl))) throw error;
  }
```

- **It tries the login first.** If that works there's nothing to do, so running it on every deploy is harmless. If it doesn't, the password is new or changed, and it sets it.
- That makes **changing the password** one edit and one deploy: no `psql`, no step to forget.
- **The password itself is never sent.** When a statement fails, Postgres writes all of it to its log, and `alter role … password 'secret'` would put the secret there. So the script sends a *verifier* instead: a salted hash, run 4,096 times over, which is what Postgres would have stored anyway. With it you can check a password, not read it.
- `escapeLiteral` puts quotes around the text and doubles any quote inside it. Parameters (`$1`) would be the usual way, but Postgres only takes them in statements that read or write rows.
- **The second look after an error** is for `pnpm dev` and `pnpm test` started at the same moment. Both see a login that doesn't work, both try to fix it, and Postgres may refuse the slower one. By then the login works, so there's nothing to report.

On your laptop none of this shows. `pnpm dev` runs the migrate script before the API, and with nothing set, both logins have a default.

## Refusing to start

*From `apps/api/src/main.ts` (shortened):*
```ts
if (env.NODE_ENV === 'production') {
  const problem = await loginProblem(pool).catch((error: unknown) => {
    // …
  });
  if (problem !== undefined) {
    logger.fatal(problem);
    process.exit(1);
  }
}
```

`loginProblem` asks Postgres who logged in, and which roles that login may switch to. If any of them is a superuser, skips row-level security, makes roles, or owns the database or a table in it (an owner can turn the policies off), the API stops, with a sentence that says which login it was given. A deploy with the wrong login fails its health check and rolls back, instead of running for months with nobody noticing.

## The API can't leak what it was never given

`compose.prod.yaml` used to pass the whole `.env` file to the API (`env_file: .env`), and the owner's password is in there. Now each container gets only the values listed for it. The migrate container gets both database logins and no Google secret. The API gets its own login and no owner's.

## What this doesn't do

Someone who can run any SQL as `tasks_api` can still call `set_config('app.user_id', …)` with your friend's id, switch to `tasks_app`, and read their rows. The database believes the API about who's asking. What's gone is everything beyond rows: no dropping tables, no turning policies off, no reading the server's files, no new accounts. Keeping other people's SQL out is still the job of parameters ([[Postgres and SQL basics]]).

## Check yourself

- Go back to your answers in "Predict first". Which one surprised you?
- Why do the tests keep a second connection as the owner (`testDb`), and what would go wrong if the app under test used that one?
- A new table `reminder` has row-level security and is only used inside `withUser`. Which role needs the grant?
- Why does `loginProblem` look at `session_user` rather than `current_user`?
