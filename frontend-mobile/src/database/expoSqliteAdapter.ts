import * as SQLite from 'expo-sqlite';
import type { SqlExecutor } from './offlineStore';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = SQLite.openDatabaseAsync('placetrack.db');
  }
  return dbPromise;
}

export const expoSqlExecutor: SqlExecutor = {
  async execAsync(sql: string) {
    const db = await getDb();
    await db.execAsync(sql);
  },
  async runAsync(sql: string, params: unknown[] = []) {
    const db = await getDb();
    await db.runAsync(sql, params as SQLite.SQLiteBindValue[]);
  },
  async getAllAsync<T>(sql: string, params: unknown[] = []) {
    const db = await getDb();
    return db.getAllAsync<T>(sql, params as SQLite.SQLiteBindValue[]);
  },
  async getFirstAsync<T>(sql: string, params: unknown[] = []) {
    const db = await getDb();
    return db.getFirstAsync<T>(sql, params as SQLite.SQLiteBindValue[]);
  }
};
