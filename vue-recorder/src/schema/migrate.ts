// Schema migrations. Each file carries schemaVersion; older files are upgraded on load.
// Version 1.0 is the first released schema, so there is nothing to migrate yet.
// Add a step here (e.g. '1.0' -> '1.1') whenever a schema changes, and keep old versions loadable.
import { SCHEMA_VERSION } from './types.ts';

type Json = Record<string, unknown>;
type Migration = { from: string; to: string; apply: (doc: Json) => Json };

const testMigrations: Migration[] = [];
const pagesMigrations: Migration[] = [];
const projectMigrations: Migration[] = [];

function run(doc: Json, migrations: Migration[], kind: string): Json {
  let current = doc;
  for (let guard = 0; current.schemaVersion !== SCHEMA_VERSION && guard < 50; guard++) {
    const m = migrations.find((x) => x.from === current.schemaVersion);
    if (!m) throw new Error(`Cannot read ${kind} with schemaVersion "${String(current.schemaVersion)}". This tool reads version ${SCHEMA_VERSION}.`);
    current = { ...m.apply(current), schemaVersion: m.to };
  }
  return current;
}

export const migrateTest = (d: Json) => run(d, testMigrations, 'test');
export const migratePages = (d: Json) => run(d, pagesMigrations, 'page file');
export const migrateProject = (d: Json) => run(d, projectMigrations, 'project file');
