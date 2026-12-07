import { getDb } from "./db";
import { createSqliteRepositories } from "./repositories/sqlite";
import type { Repositories } from "./repositories/types";

let repos: Repositories | null = null;

/** Default repository set (SQLite). Swap this factory to move to PostgreSQL. */
export function getRepositories(): Repositories {
  if (!repos) repos = createSqliteRepositories(getDb());
  return repos;
}

export function setRepositoriesForTests(r: Repositories | null): void {
  repos = r;
}

export type { Repositories } from "./repositories/types";
