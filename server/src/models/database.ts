import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { AsyncLocalStorage } from 'async_hooks';
import { types } from 'util';
import { acquireDataLock } from '../utils/dataLock';

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '../../data'));
const dbPath = path.join(DATA_DIR, 'innovation.db');

// SQLite writes pages in place; the exclusive lock keeps maintenance tools from racing the app.
let db: Database.Database | undefined;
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

function requireDatabase(): Database.Database {
  assertSynchronousContext();
  if (!db) throw new Error('Database is closed or has not been initialized');
  return db;
}

function configureConnection(connection: Database.Database): void {
  // WAL needs shared-memory support and silently stays off on filesystems without it.
  if (connection.pragma('journal_mode = WAL', { simple: true }) !== 'wal') {
    throw new Error('Could not enable database write-ahead journalling');
  }
  connection.pragma('synchronous = FULL');
  if (connection.pragma('synchronous', { simple: true }) !== 2) {
    throw new Error('Could not enable full database synchronous durability');
  }
  enableForeignKeys(connection);
}

function enableForeignKeys(connection: Database.Database): void {
  connection.pragma('foreign_keys = ON');
  if (connection.pragma('foreign_keys', { simple: true }) !== 1) {
    throw new Error('Could not enable database foreign key enforcement');
  }
}

// A plain file copy is only a complete backup once the WAL has been folded into the main file.
export function checkpointWal(connection: Database.Database): void {
  const [result] = connection.pragma('wal_checkpoint(TRUNCATE)') as { busy: number }[];
  if (result?.busy !== 0) throw new Error('数据库写入日志仍被其他连接占用，无法归档到主文件');
}

export function saveDb() {
  assertSynchronousContext();
  if (inTransaction) throw new Error('Cannot save manually inside a transaction');
  if (!db) return;
  checkpointWal(db);
}

// Raw connection access is for maintenance; application writes belong in run/transaction.
export function getDb(): Database.Database | undefined {
  assertSynchronousContext();
  return db;
}

// Helper: run a query and return all rows as objects
export function queryAll(sql: string, params: any[] = []): any[] {
  return requireDatabase().prepare(sql).all(...params);
}

// Helper: run a query and return the first row
export function queryOne(sql: string, params: any[] = []): any | null {
  return requireDatabase().prepare(sql).get(...params) ?? null;
}

// Synchronous only. Nested transactions are rejected before invoking their callback.
export function transaction<T>(work: () => T): T {
  const connection = requireDatabase();
  if (inTransaction) throw new Error('Nested transactions are not supported');
  if (typeof work !== 'function' || types.isAsyncFunction(work)) {
    throw new TypeError('Transaction callbacks must be synchronous, not async');
  }
  const context = { active: true };
  inTransaction = true;
  try {
    connection.exec('BEGIN');
    const result = transactionContext.run(context, work);
    context.active = false;
    if (result != null && typeof (result as any).then === 'function') {
      // Reject returned promises too, including non-async functions that schedule work.
      // Their deferred database calls inherit the closed context and cannot mutate state.
      if (types.isPromise(result)) result.catch(() => {});
      throw new TypeError('Transaction callbacks must be synchronous, not return a promise');
    }
    connection.exec('COMMIT');
    return result;
  } catch (error) {
    // A statement-level failure can already have ended the transaction.
    try { connection.exec('ROLLBACK'); } catch { /* Preserve the original error. */ }
    throw error;
  } finally {
    context.active = false;
    inTransaction = false;
  }
}

// Helper: run a statement (INSERT/UPDATE/DELETE)
export function run(sql: string, params: any[] = []): { lastId: number; changes: number } {
  const connection = requireDatabase();
  const execute = () => {
    const info = connection.prepare(sql).run(...params);
    return { lastId: Number(info.lastInsertRowid), changes: info.changes };
  };
  return inTransaction ? execute() : transaction(execute);
}

export async function initDatabase(): Promise<Database.Database> {
  assertSynchronousContext();
  if (db) return db;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  releaseDataLock = acquireDataLock(DATA_DIR);
  try {
    const connection = new Database(dbPath);
    db = connection;
    configureConnection(connection);
    transaction(() => {
      connection.exec(initSQL);
      const columns = new Set(queryAll('PRAGMA table_info(users)').map(column => column.name));
      if (!columns.has('is_active')) {
        connection.exec('ALTER TABLE users ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1');
      }
      if (!columns.has('token_version')) {
        connection.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 0');
      }
      const projectColumns = new Set(queryAll('PRAGMA table_info(innovations)').map(column => column.name));
      for (const [name, definition] of Object.entries({
        revision: 'INTEGER NOT NULL DEFAULT 1', source_type: 'TEXT', competition_year: 'INTEGER',
        competition_name: 'TEXT', award: 'TEXT', team_members: 'TEXT', project_department: 'TEXT',
        implementation_status: 'TEXT', outcomes: 'TEXT',
      })) {
        if (!projectColumns.has(name)) connection.exec(`ALTER TABLE innovations ADD COLUMN ${name} ${definition}`);
      }
      connection.exec(defaultCategories);
    });
    return connection;
  } catch (error) {
    db?.close();
    db = undefined;
    releaseDataLock?.();
    releaseDataLock = undefined;
    throw error;
  }
}

// Checkpointing on close leaves one complete main file, with no write-ahead sidecars to copy.
export function closeDatabase(): void {
  assertSynchronousContext();
  if (inTransaction) throw new Error('Cannot close database during a transaction');
  if (db) {
    checkpointWal(db);
    db.close();
  }
  db = undefined;
  releaseDataLock?.();
  releaseDataLock = undefined;
}

export default { initDatabase, getDb, queryAll, queryOne, run, transaction, saveDb, closeDatabase };
