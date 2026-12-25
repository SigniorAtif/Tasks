// The two Postgres logins (migration 0010). The owner's applies migrations. The API's,
// `tasks_api`, can only read and write rows, and is the only one the running API holds.

import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { type ClientBase, escapeLiteral, type Pool } from 'pg';
import { createPool } from './pool.ts';

/** The login the API uses. The migration makes it, so its name is fixed. */
export const API_ROLE = 'tasks_api';

/**
 * Lets `tasks_api` log in with the password in `apiUrl` (the API's DATABASE_URL). Run as the
 * owner, after the migrations. Does nothing when that login already works, so running it on
 * every deploy is harmless, and a changed password takes effect with the next one.
 */
export async function enableApiLogin(owner: Pool, apiUrl: string, role = API_ROLE): Promise<void> {
  const { username, password } = new URL(apiUrl);
  if (username !== role) {
    throw new Error(`DATABASE_URL must log in as ${role}, not ${username || 'nobody'}`);
  }
  if (password === '') throw new Error(`DATABASE_URL has no password for ${role}`);
  if (await canLogIn(apiUrl)) return;
  const verifier = scramVerifier(decodeURIComponent(password));
  try {
    await owner.query(`alter role ${role} with login password ${escapeLiteral(verifier)}`);
  } catch (error) {
    // Two of these at once (`pnpm dev` and `pnpm test`): one is refused, and the other did it.
    if (!(await canLogIn(apiUrl))) throw error;
  }
}

/**
 * What Postgres itself stores for a password (SCRAM-SHA-256, RFC 5803): enough to check it,
 * not to find it out. Sent instead of the password, which Postgres would write to its log
 * with the statement if that failed.
 */
function scramVerifier(password: string): string {
  const rounds = 4096;
  const salt = randomBytes(16);
  const salted = pbkdf2Sync(password, salt, rounds, 32, 'sha256');
  const key = (name: string) => createHmac('sha256', salted).update(name).digest();
  const stored = createHash('sha256').update(key('Client Key')).digest('base64');
  const server = key('Server Key').toString('base64');
  return `SCRAM-SHA-256$${rounds}:${salt.toString('base64')}$${stored}:${server}`;
}

async function canLogIn(url: string): Promise<boolean> {
  const pool = createPool(url);
  try {
    await pool.query('select 1');
    return true;
  } catch {
    return false;
  } finally {
    await pool.end();
  }
}

/**
 * Why the API shouldn't run with this login, or `undefined` when it's a limited one. Too
 * strong: one that is, or may switch to, a role that skips row-level security (a superuser,
 * BYPASSRLS), makes roles, or owns the database or its tables and so could turn it off.
 */
export async function loginProblem(db: Pool | ClientBase): Promise<string | undefined> {
  const { rows } = await db.query<{ name: string; tooStrong: boolean }>(
    `select session_user as name, exists (
       select from pg_roles r
        where pg_has_role(session_user, r.oid, 'MEMBER')
          and (r.rolsuper or r.rolbypassrls or r.rolcreaterole
            or r.oid = (select datdba from pg_database where datname = current_database())
            or r.oid in (select relowner from pg_class
                          where relnamespace = 'public'::regnamespace))
     ) as "tooStrong"`,
  );
  const login = rows[0];
  if (login && !login.tooStrong) return undefined;
  return `DATABASE_URL logs in as ${login?.name ?? 'an unknown role'}, which can skip row-level security. The API must use ${API_ROLE}.`;
}
