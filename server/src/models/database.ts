import initSqlJs, { SqlJsStatic } from 'sql.js';
type SqlJsDatabase = any;
import path from 'path';
import fs from 'fs';
import { randomUUID } from 'crypto';
import { AsyncLocalStorage } from 'async_hooks';
import { types } from 'util';
import { acquireDataLock } from '../utils/dataLock';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '../../data'));
const dbPath = path.join(DATA_DIR, 'innovation.db');

// sql.js keeps a private in-memory copy: this module requires a single writer process.
let db: SqlJsDatabase;
let SQL: SqlJsStatic;
let initializing: Promise<SqlJsDatabase> | undefined;
let persistedData: Uint8Array | undefined;
let releaseDataLock: (() => void) | undefined;
let inTransaction = false;
const transactionContext = new AsyncLocalStorage<{ active: boolean }>();

const initSQL = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    display_name TEXT NOT NULL,
    email TEXT,
    avatar TEXT,
    role TEXT DEFAULT 'user',
    is_active INTEGER NOT NULL DEFAULT 1,
    token_version INTEGER NOT NULL DEFAULT 0,
    department TEXT,
    created_at DATETIME DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS innovations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    summary TEXT NOT NULL,
    content TEXT NOT NULL,
    category TEXT NOT NULL,
    tags TEXT,
    author_id INTEGER NOT NULL,
    status TEXT DEFAULT 'draft',
    cover_image TEXT,
    likes_count INTEGER DEFAULT 0,
    views_count INTEGER DEFAULT 0,
    comments_count INTEGER DEFAULT 0,
    ai_suggestion TEXT,
    reject_reason TEXT,
    reviewer_id INTEGER,
    reviewed_at DATETIME,
    created_at DATETIME DEFAULT (datetime('now','localtime')),
    updated_at DATETIME DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (author_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    innovation_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    parent_id INTEGER,
    created_at DATETIME DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (innovation_id) REFERENCES innovations(id),
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS likes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    innovation_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT (datetime('now','localtime')),
    UNIQUE(innovation_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS favorites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    innovation_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT (datetime('now','localtime')),
    UNIQUE(innovation_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    content TEXT,
    related_id INTEGER,
    is_read INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    description TEXT,
    icon TEXT,
    sort_order INTEGER DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );

  CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    innovation_id INTEGER NOT NULL,
    stored_name TEXT NOT NULL,
    original_name TEXT NOT NULL,
    mime_type TEXT,
    size INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT (datetime('now','localtime')),
    FOREIGN KEY (innovation_id) REFERENCES innovations(id)
  );

  CREATE TABLE IF NOT EXISTS project_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    innovation_id INTEGER NOT NULL REFERENCES innovations(id),
    actor_id INTEGER NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    from_status TEXT,
    to_status TEXT NOT NULL,
    reason TEXT,
    created_at DATETIME DEFAULT (datetime('now','localtime'))
  );

  CREATE TABLE IF NOT EXISTS uploaded_files (
    stored_name TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    original_name TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at DATETIME DEFAULT (datetime('now','localtime'))
  );
`;

const defaultCategories = `
  INSERT OR IGNORE INTO categories (name, description, icon, sort_order) VALUES
    ('流程优化', '优化现有工作流程，提升效率', 'ThunderboltOutlined', 1);
  INSERT OR IGNORE INTO categories (name, description, icon, sort_order) VALUES
    ('技术创新', '引入新技术或改进现有技术方案', 'ExperimentOutlined', 2);
  INSERT OR IGNORE INTO categories (name, description, icon, sort_order) VALUES
    ('产品创意', '新产品构想或现有产品改进', 'BulbOutlined', 3);
  INSERT OR IGNORE INTO categories (name, description, icon, sort_order) VALUES
    ('管理改善', '管理方式创新与改善', 'TeamOutlined', 4);
  INSERT OR IGNORE INTO categories (name, description, icon, sort_order) VALUES
    ('降本增效', '降低成本、提高效率的方案', 'RiseOutlined', 5);
  INSERT OR IGNORE INTO categories (name, description, icon, sort_order) VALUES
    ('安全环保', '安全生产与环保相关创新', 'SafetyOutlined', 6);
  INSERT OR IGNORE INTO categories (name, description, icon, sort_order) VALUES
    ('数字化转型', '数字化、智能化相关创新', 'CloudOutlined', 7);
  INSERT OR IGNORE INTO categories (name, description, icon, sort_order) VALUES
    ('其他', '其他类型创新', 'AppstoreOutlined', 8);
`;

function assertSynchronousContext(): void {
  if (transactionContext.getStore()?.active === false) {
    throw new Error('Database work must remain inside its synchronous transaction callback');
  }
}

function requireDatabase(): SqlJsDatabase {
  assertSynchronousContext();
  if (!db) throw new Error('Database is closed or has not been initialized');
  return db;
}

function enableForeignKeys(connection: SqlJsDatabase): void {
  connection.run('PRAGMA foreign_keys = ON;');
  if (connection.exec('PRAGMA foreign_keys;')[0]?.values[0]?.[0] !== 1) {
    throw new Error('Could not enable database foreign key enforcement');
  }
}

function exportDatabase(): Uint8Array {
  try {
    return db.export();
  } finally {
    // sql.js export closes/reopens SQLite, resetting connection-level PRAGMAs.
    enableForeignKeys(db);
  }
}

function restoreDatabase(data: Uint8Array): void {
  const restored = new SQL.Database(data);
  try {
    enableForeignKeys(restored);
  } catch (error) {
    restored.close();
    throw error;
  }
  db.close();
  db = restored;
}

function persistDatabase(data: Uint8Array): void {
  const temporaryPath = path.join(DATA_DIR, `.innovation.db.${process.pid}.${randomUUID()}.tmp`);
  let descriptor: number | undefined;
  let ownsTemporary = false;
  try {
    descriptor = fs.openSync(temporaryPath, 'wx');
    ownsTemporary = true;
    fs.writeFileSync(descriptor, data);
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    // Never unlink the destination first: a failed rename must leave it untouched.
    fs.renameSync(temporaryPath, dbPath);
    ownsTemporary = false;
  } finally {
    if (descriptor !== undefined) {
      try { fs.closeSync(descriptor); } catch { /* Preserve the original persistence error. */ }
    }
    if (ownsTemporary) {
      try { fs.unlinkSync(temporaryPath); } catch { /* Never remove another writer's files. */ }
    }
  }
}

export function saveDb() {
  assertSynchronousContext();
  if (inTransaction) throw new Error('Cannot save manually inside a transaction');
  if (!db) return;
  try {
    const data = exportDatabase();
    persistDatabase(data);
    persistedData = data;
  } catch (error) {
    if (persistedData) restoreDatabase(persistedData);
    throw error;
  }
}

// Raw connection access is for maintenance; application writes belong in run/transaction.
// A rollback may replace the connection, so callers must not retain it across operations.
export function getDb(): SqlJsDatabase {
  assertSynchronousContext();
  return db;
}

// Helper: run a query and return all rows as objects
export function queryAll(sql: string, params: any[] = []): any[] {
  const stmt = requireDatabase().prepare(sql);
  try {
    if (params.length > 0) stmt.bind(params);
    const results: any[] = [];
    while (stmt.step()) {
      results.push(stmt.getAsObject());
    }
    return results;
  } finally {
    stmt.free();
  }
}

// Helper: run a query and return the first row
export function queryOne(sql: string, params: any[] = []): any | null {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

// Synchronous only. Nested transactions are rejected before invoking their callback.
// SQLite handles logical atomicity; the snapshot also undoes a failed durable save.
export function transaction<T>(work: () => T): T {
  requireDatabase();
  if (inTransaction) throw new Error('Nested transactions are not supported');
  if (typeof work !== 'function' || types.isAsyncFunction(work)) {
    throw new TypeError('Transaction callbacks must be synchronous, not async');
  }
  const before = exportDatabase();
  const context = { active: true };
  inTransaction = true;
  try {
    db.run('BEGIN TRANSACTION;');
    const result = transactionContext.run(context, work);
    context.active = false;
    if (result != null && typeof (result as any).then === 'function') {
      // Reject returned promises too, including non-async functions that schedule work.
      // Their deferred database calls inherit the closed context and cannot mutate state.
      if (types.isPromise(result)) result.catch(() => {});
      throw new TypeError('Transaction callbacks must be synchronous, not return a promise');
    }
    db.run('COMMIT;');
    const data = exportDatabase();
    persistDatabase(data);
    persistedData = data;
    return result;
  } catch (error) {
    restoreDatabase(before);
    throw error;
  } finally {
    context.active = false;
    inTransaction = false;
  }
}

// Helper: run a statement (INSERT/UPDATE/DELETE)
export function run(sql: string, params: any[] = []): { lastId: number; changes: number } {
  requireDatabase();
  const execute = () => {
    db.run(sql, params);
    const lastId = (db.exec('SELECT last_insert_rowid() as id')[0]?.values[0]?.[0] as number) || 0;
    const changes = db.getRowsModified();
    return { lastId, changes };
  };
  return inTransaction ? execute() : transaction(execute);
}

export async function initDatabase(): Promise<SqlJsDatabase> {
  assertSynchronousContext();
  if (db) return db;
  if (initializing) return initializing;
  initializing = (async () => {
    SQL = await initSqlJs();
    fs.mkdirSync(DATA_DIR, { recursive: true });
    releaseDataLock = acquireDataLock(DATA_DIR);
    try {
      persistedData = fs.existsSync(dbPath) ? fs.readFileSync(dbPath) : undefined;
      db = new SQL.Database(persistedData);
      enableForeignKeys(db);
      transaction(() => {
        db.run(initSQL);
        const columns = new Set(queryAll('PRAGMA table_info(users)').map(column => column.name));
        if (!columns.has('is_active')) {
          db.run('ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1');
        }
        if (!columns.has('token_version')) {
          db.run('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0');
        }
        const projectColumns = new Set(queryAll('PRAGMA table_info(innovations)').map(column => column.name));
        for (const [name, definition] of Object.entries({
          revision: 'INTEGER NOT NULL DEFAULT 1', source_type: 'TEXT', competition_year: 'INTEGER',
          competition_name: 'TEXT', award: 'TEXT', team_members: 'TEXT', project_department: 'TEXT',
          implementation_status: 'TEXT', outcomes: 'TEXT',
        })) {
          if (!projectColumns.has(name)) db.run(`ALTER TABLE innovations ADD COLUMN ${name} ${definition}`);
        }
        db.run(defaultCategories);
      });
      return db;
    } catch (error) {
      db?.close();
      db = undefined;
      persistedData = undefined;
      releaseDataLock?.();
      releaseDataLock = undefined;
      throw error;
    }
  })();
  try {
    return await initializing;
  } finally {
    initializing = undefined;
  }
}

// All managed writes are already durable; shutdown must not create an extra save.
export function closeDatabase(): void {
  assertSynchronousContext();
  if (inTransaction || initializing) throw new Error('Cannot close database during a transaction or initialization');
  if (db) db.close();
  db = undefined;
  persistedData = undefined;
  releaseDataLock?.();
  releaseDataLock = undefined;
}

export default { initDatabase, getDb, queryAll, queryOne, run, transaction, saveDb, closeDatabase };
