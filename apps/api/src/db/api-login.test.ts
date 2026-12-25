// The API's own login against real Postgres: what it can do, and what it can't.

import { beforeEach, describe, expect, it } from 'vitest';
import { withLogin } from '../env.ts';
import { apiDb, apiPool, resetDatabase, testDb, testPool } from '../test/database.ts';
import { testDatabaseUrl } from '../test/env.ts';
import { enableApiLogin, loginProblem } from './api-login.ts';
import { createPool } from './pool.ts';
import { authUser, scheduleGroup } from './schema.ts';
import { withUser } from './user-scope.ts';

beforeEach(() => resetDatabase());

describe("the API's login", () => {
  it.each([
    ['read the calendar outside withUser', 'select * from schedule_group'],
    ['delete from it', 'delete from series'],
    ['read the counts', 'select * from app_events'],
    ['turn row-level security off', 'alter table series disable row level security'],
    ['drop a policy', 'drop policy series_owner on series'],
    ['add a table', 'create table extra (id int)'],
    ['drop a table', 'drop table auth_user'],
    ['empty a table', 'truncate profile'],
    ['make a login', 'create role mallory login'],
    ['make itself a superuser', 'alter role tasks_api superuser'],
    ['become the owner', `set role "${new URL(testDatabaseUrl()).username}"`],
    ['read the migrations', 'select * from drizzle.__drizzle_migrations'],
    ['read files on the server', "select pg_read_file('/etc/passwd')"],
    ['run a program on the server', "copy (select 1) to program 'true'"],
  ])("can't %s", async (_, statement) => {
    await expect(apiPool.query(statement)).rejects.toMatchObject({ code: '42501' });
  });

  it("can't skip the policies by turning them off for itself", async () => {
    const [alice, bob] = await testDb
      .insert(authUser)
      .values(['alice', 'bob'].map((name) => ({ name, email: `${name}@example.com` })))
      .returning();
    if (!alice || !bob) throw new Error('insert returned nothing');
    await testDb.insert(scheduleGroup).values({ userId: alice.id, name: 'Pottery' });

    expect(
      await withUser(apiDb, alice.id, ({ tx }) => tx.select().from(scheduleGroup)),
    ).toHaveLength(1);
    expect(await withUser(apiDb, bob.id, ({ tx }) => tx.select().from(scheduleGroup))).toEqual([]);
    const client = await apiPool.connect();
    try {
      await client.query('begin; set local role tasks_app; set local row_security = off');
      await expect(client.query('select * from schedule_group')).rejects.toMatchObject({
        code: '42501',
      });
    } finally {
      await client.query('rollback');
      client.release();
    }
  });
});

describe('loginProblem', () => {
  it("accepts the API's login and refuses the owner's", async () => {
    expect(await loginProblem(apiPool)).toBeUndefined();
    expect(await loginProblem(testPool)).toMatch(/can skip row-level security/);
  });

  it.each([
    ['may switch to a role that skips the policies', 'create role helper bypassrls'],
    [
      'may switch to one that owns a table',
      'create role helper; alter table series owner to helper',
    ],
  ])('refuses a login that %s', async (_, makeHelper) => {
    // All undone at the end: roles belong to the whole server.
    const client = await testPool.connect();
    try {
      await client.query(`begin; ${makeHelper}; grant helper to tasks_api`);
      await client.query('set local session authorization tasks_api');
      expect(await loginProblem(client)).toMatch(/^DATABASE_URL logs in as tasks_api, which can/);
    } finally {
      await client.query('rollback');
      client.release();
    }
  });
});

describe('enableApiLogin', () => {
  // Another role's name in the URL, and no password: refused before any statement runs.
  it.each(['postgres://tasks:tasks@localhost/x', 'postgres://tasks_api@localhost/x'])(
    'refuses %s',
    async (url) => {
      await expect(enableApiLogin(testPool, url)).rejects.toThrow('DATABASE_URL');
    },
  );

  it('sets a new password, and does it once when two run together', async () => {
    // A role of its own: the other tests are logged in as the real one.
    const url = withLogin(testDatabaseUrl(), 'tasks_api_test', "it's 100% new");
    await testPool.query('drop role if exists tasks_api_test; create role tasks_api_test');
    try {
      await Promise.all([1, 2].map(() => enableApiLogin(testPool, url, 'tasks_api_test')));
      const pool = createPool(url);
      const { rows } = await pool.query('select current_user as name').finally(() => pool.end());
      expect(rows).toEqual([{ name: 'tasks_api_test' }]);
    } finally {
      await testPool.query('drop role tasks_api_test');
    }
  });
});
