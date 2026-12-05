import { Pool } from "pg";

export interface Sql { rows<T>(text: string, values?: unknown[]): Promise<T[]> }
export interface Database { tx<T>(fn: (sql: Sql) => Promise<T>): Promise<T> }
export function postgres(url: string): Database {
  const pool = new Pool({ connectionString: url, max: 4, connectionTimeoutMillis: 5000, statement_timeout: 10000 });
  return { async tx(fn) {
    const client = await pool.connect();
    try {
      await client.query("begin isolation level repeatable read");
      const result = await fn({ async rows<T>(text: string, values?: unknown[]) { return (await client.query(text, values)).rows as T[]; } });
      await client.query("commit");
      return result;
    } catch (error) { await client.query("rollback"); throw error; }
    finally { client.release(); }
  } };
}
