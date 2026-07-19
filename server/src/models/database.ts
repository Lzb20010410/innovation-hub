import initSqlJs from 'sql.js';
type SqlJsDatabase = any;
import path from 'path';
import fs from 'fs';

const dataDir = path.join(__dirname, '../../data');
const dbPath = path.join(dataDir, 'innovation.db');

if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

let db: SqlJsDatabase;

const initSQL = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    display_name TEXT NOT NULL,
    email TEXT,
    avatar TEXT,
    role TEXT DEFAULT 'user',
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

export function saveDb() {
  if (db) {
    const data = db.export();
    const buffer = Buffer.from(data);
    fs.writeFileSync(dbPath, buffer);
  }
}

export function getDb(): SqlJsDatabase {
  return db;
}

// Helper: run a query and return all rows as objects
export function queryAll(sql: string, params: any[] = []): any[] {
  const stmt = db.prepare(sql);
  if (params.length > 0) stmt.bind(params);
  const results: any[] = [];
  while (stmt.step()) {
    results.push(stmt.getAsObject());
  }
  stmt.free();
  return results;
}

// Helper: run a query and return the first row
export function queryOne(sql: string, params: any[] = []): any | null {
  const rows = queryAll(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

// Helper: run a statement (INSERT/UPDATE/DELETE)
export function run(sql: string, params: any[] = []): { lastId: number; changes: number } {
  db.run(sql, params);
  const lastId = (db.exec("SELECT last_insert_rowid() as id")[0]?.values[0]?.[0] as number) || 0;
  const changes = db.getRowsModified();
  saveDb();
  return { lastId, changes };
}

export async function initDatabase(): Promise<SqlJsDatabase> {
  const SQL = await initSqlJs();

  if (fs.existsSync(dbPath)) {
    const fileBuffer = fs.readFileSync(dbPath);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run("PRAGMA foreign_keys = ON;");
  db.run(initSQL);
  db.run(defaultCategories);
  saveDb();

  return db;
}

export default { initDatabase, getDb, queryAll, queryOne, run, saveDb };
