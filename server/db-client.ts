import fs from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";

export type SqlValue = string | number | null;

export interface DbClient {
  kind: "local" | "turso";
  queryOne<T>(sql: string, args?: SqlValue[]): Promise<T | undefined>;
  queryAll<T>(sql: string, args?: SqlValue[]): Promise<T[]>;
  execute(sql: string, args?: SqlValue[]): Promise<void>;
  execStatements(statements: string[]): Promise<void>;
  close(): void;
}

export async function createLocalDbClient(dbPath?: string): Promise<DbClient> {
  if (process.env.VERCEL === "1" && dbPath !== ":memory:") {
    throw new Error(
      "TURSO_DATABASE_URL must be configured when running on Vercel serverless.",
    );
  }
  const { DatabaseSync } = await import("node:sqlite");
  const resolvedPath = dbPath ?? path.resolve(process.cwd(), "data", "kinship.db");
  if (resolvedPath !== ":memory:") {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  const db: DatabaseSync = new DatabaseSync(resolvedPath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");

  return {
    kind: "local",
    async queryOne<T>(sql: string, args: SqlValue[] = []): Promise<T | undefined> {
      return db.prepare(sql).get(...args) as unknown as T | undefined;
    },
    async queryAll<T>(sql: string, args: SqlValue[] = []): Promise<T[]> {
      return db.prepare(sql).all(...args) as unknown as T[];
    },
    async execute(sql: string, args: SqlValue[] = []): Promise<void> {
      db.prepare(sql).run(...args);
    },
    async execStatements(statements: string[]): Promise<void> {
      for (const stmt of statements) {
        const trimmed = stmt.trim();
        if (trimmed) db.exec(trimmed);
      }
    },
    close(): void {
      db.close();
    },
  };
}

export async function createTursoDbClient(
  url: string,
  authToken?: string,
): Promise<DbClient> {
  const { createClient } = await import("@libsql/client/web");
  const client = createClient({
    url,
    authToken: authToken || undefined,
  });

  return {
    kind: "turso",
    async queryOne<T>(sql: string, args: SqlValue[] = []): Promise<T | undefined> {
      const res = await client.execute({ sql, args });
      return res.rows[0] as unknown as T | undefined;
    },
    async queryAll<T>(sql: string, args: SqlValue[] = []): Promise<T[]> {
      const res = await client.execute({ sql, args });
      return res.rows as unknown as T[];
    },
    async execute(sql: string, args: SqlValue[] = []): Promise<void> {
      await client.execute({ sql, args });
    },
    async execStatements(statements: string[]): Promise<void> {
      const filtered = statements.map((s) => s.trim()).filter(Boolean);
      if (filtered.length === 0) return;
      await client.batch(filtered, "write");
    },
    close(): void {
      client.close();
    },
  };
}
