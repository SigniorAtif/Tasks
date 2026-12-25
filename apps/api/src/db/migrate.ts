// `pnpm db:migrate`, or `node apps/api/src/db/migrate.ts` in the image: bring the
// database up to date as its owner (MIGRATION_DATABASE_URL), let the API's login in with
// the password from DATABASE_URL, then exit.

import { loadMigrationEnv } from '../env.ts';
import { createLogger } from '../logger.ts';
import { enableApiLogin } from './api-login.ts';
import { MIGRATIONS_FOLDER, runMigrations } from './migrations.ts';
import { createPool } from './pool.ts';

const env = loadMigrationEnv();
const logger = createLogger(env);
const pool = createPool(env.MIGRATION_DATABASE_URL);

try {
  await runMigrations(pool);
  await enableApiLogin(pool, env.DATABASE_URL);
  logger.info({ folder: MIGRATIONS_FOLDER }, 'migrations applied');
} catch (error) {
  logger.error({ err: error }, 'migrations failed');
  process.exitCode = 1;
} finally {
  await pool.end();
}
