// The two Postgres logins (migration 0010). The owner's applies migrations. The API's,
// `tasks_api`, can only read and write rows, and is the only one the running API holds.

import { escapeLiteral, type Pool } from 'pg';
import { createPool } from './pool.ts';

/** The login the API uses. The migration makes it, so its name is fixed. */
export const API_ROLE = 'tasks_api';

/**
 * Lets `tasks_api` log in with the password in `apiUrl` (the API's DATABASE_URL). Run as the
 * owner, after the migrations. Does nothing when that login already works, so running it on
 * every deploy is harmless, and a changed password takes effect with the next one.
 */
export async function enableApiLogin(owner: Pool, apiUrl: string): Promise<void> {
  const { username, password } = new URL(apiUrl);
  if (username !== API_ROLE) {
    throw new Error(`DATABASE_URL must log in as ${API_ROLE}, not ${username || 'nobody'}`);
  }
  if (password === '') throw new Error(`DATABASE_URL has no password for ${API_ROLE}`);
  if (await canLogIn(apiUrl)) return;
  // A role's password can't be a query parameter, so it's quoted into the statement.
  const quoted = escapeLiteral(decodeURIComponent(password));
  try {
    await owner.query(`alter role ${API_ROLE} with login password ${quoted}`);
  } catch (error) {
    // Not the error itself: logged, it could carry the statement and so the password.
    const code = (error as { code?: string }).code ?? 'unknown';
    throw new Error(`Couldn't set the password of ${API_ROLE} (Postgres error ${code})`);
  }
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
 * Why the API shouldn't run with this login, or `undefined` when it's a limited one. A
 * superuser, the database's owner and a role that skips row-level security can all read
 * every user's rows.
 */
export async function loginProblem(pool: Pool): Promise<string | undefined> {
  const { rows } = await pool.query<{ name: string; tooStrong: boolean }>(
    `select r.rolname as name,
            r.rolsuper or r.rolbypassrls or r.rolcreaterole
              or pg_has_role(r.oid, d.datdba, 'MEMBER') as "tooStrong"
       from pg_roles r, pg_database d
      where r.rolname = session_user and d.datname = current_database()`,
  );
  const login = rows[0];
  if (login && !login.tooStrong) return undefined;
  return `DATABASE_URL logs in as ${login?.name ?? 'an unknown role'}, which can skip row-level security. The API must use ${API_ROLE}.`;
}
