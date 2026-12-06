import fs from 'fs';
import path from 'path';
import { createHash } from 'crypto';
import Database from 'better-sqlite3';
import { acquireDataLock } from './dataLock';
import { checkpointWal } from '../models/database';

type Entry = { path: string; size: number; sha256: string };
type Manifest = { version: number; createdAt: string; files: Entry[] };

function regularFile(file: string): void {
  if (!fs.lstatSync(file).isFile()) throw new Error('备份只接受普通文件，不能包含符号链接');
}

function entries(directory: string): Entry[] {
  const names = ['innovation.db'];
  const uploads = path.join(directory, 'uploads');
  if (fs.existsSync(uploads)) {
    if (!fs.lstatSync(uploads).isDirectory()) throw new Error('附件目录无效');
    for (const name of fs.readdirSync(uploads).sort()) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name)) throw new Error('附件存储路径无效');
      names.push(`uploads/${name}`);
    }
  }
  return names.map(name => {
    const file = path.join(directory, name); regularFile(file);
    const data = fs.readFileSync(file);
    return { path: name, size: data.length, sha256: createHash('sha256').update(data).digest('hex') };
  });
}

function checkDatabase(directory: string): void {
  // Read-write on purpose: a readonly connection leaves -wal/-shm sidecars behind in the directory.
  const db = new Database(path.join(directory, 'innovation.db'), { fileMustExist: true });
  try {
    if (db.pragma('integrity_check', { simple: true }) !== 'ok' || (db.pragma('foreign_key_check') as unknown[]).length) throw new Error('数据库完整性检查失败');
    for (const table of ['attachments', 'uploaded_files']) {
      if (!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)) continue;
      for (const row of db.prepare(`SELECT stored_name FROM ${table}`).all() as { stored_name: unknown }[]) {
        const name = row.stored_name;
        if (typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name)) throw new Error('数据库附件路径无效');
        const file = path.join(directory, 'uploads', name);
        if (!fs.existsSync(file)) throw new Error('存在缺失的附件，不能生成完整备份');
        regularFile(file);
      }
    }
  } finally { db.close(); }
}

function separateDestination(source: string, destination: string): void {
  const relative = path.relative(path.resolve(source), path.resolve(destination));
  if (!relative || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative))) throw new Error('目标目录不能位于源目录内');
  if (fs.existsSync(destination)) throw new Error('目标目录已存在，拒绝覆盖');
}

function copyFiles(source: string, destination: string, files: Entry[]): void {
  fs.mkdirSync(path.join(destination, 'uploads'), { mode: 0o700 });
  for (const entry of files) {
    const target = path.join(destination, entry.path);
    const descriptor = fs.openSync(target, 'wx', 0o600);
    try { fs.writeFileSync(descriptor, fs.readFileSync(path.join(source, entry.path))); fs.fsyncSync(descriptor); }
    finally { fs.closeSync(descriptor); }
  }
}

export async function verifyBackup(directory: string): Promise<Manifest> {
  if (!fs.lstatSync(directory).isDirectory()) throw new Error('备份目录无效');
  const file = path.join(directory, 'manifest.json'); regularFile(file);
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Manifest;
  if (manifest.version !== 1 || !Array.isArray(manifest.files) || !manifest.files.length) throw new Error('备份清单格式无效');
  const seen = new Set<string>();
  for (const entry of manifest.files) {
    if (!entry || typeof entry.path !== 'string' || !/^(innovation\.db|uploads\/[a-zA-Z0-9][a-zA-Z0-9._-]*)$/.test(entry.path) || seen.has(entry.path)) throw new Error('备份清单路径无效');
    if (!Number.isSafeInteger(entry.size) || entry.size < 0 || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error('备份校验值无效');
    seen.add(entry.path);
  }
  const actual = entries(directory);
  if (actual.length !== manifest.files.length || actual.some(entry => !manifest.files.some(saved => saved.path === entry.path && saved.size === entry.size && saved.sha256 === entry.sha256))) throw new Error('备份校验失败：文件缺失或已被修改');
  checkDatabase(directory);
  return manifest;
}

export async function backupData(source: string, destination: string): Promise<void> {
  separateDestination(source, destination);
  if (!fs.lstatSync(source).isDirectory()) throw new Error('源数据目录无效');
  const release = acquireDataLock(source);
  let created = false;
  try {
    // Recent commits live in the WAL; copying only innovation.db would silently drop them.
    const writer = new Database(path.join(source, 'innovation.db'), { fileMustExist: true });
    try { checkpointWal(writer); } finally { writer.close(); }
    checkDatabase(source);
    const files = entries(source);
    fs.mkdirSync(destination, { mode: 0o700 }); created = true;
    copyFiles(source, destination, files);
    const manifest = { version: 1, createdAt: new Date().toISOString(), files };
    const descriptor = fs.openSync(path.join(destination, 'manifest.json'), 'wx', 0o600);
    try { fs.writeFileSync(descriptor, JSON.stringify(manifest, null, 2)); fs.fsyncSync(descriptor); }
    finally { fs.closeSync(descriptor); }
    await verifyBackup(destination);
  } catch (error) {
    if (created) fs.rmSync(destination, { recursive: true, force: true });
    throw error;
  } finally { release(); }
}

export async function restoreData(source: string, destination: string): Promise<void> {
  separateDestination(source, destination);
  const manifest = await verifyBackup(source);
  fs.mkdirSync(destination, { mode: 0o700 });
  const release = acquireDataLock(destination);
  try {
    copyFiles(source, destination, manifest.files);
    const copied = entries(destination);
    if (copied.some(entry => !manifest.files.some(saved => saved.path === entry.path && saved.size === entry.size && saved.sha256 === entry.sha256))) throw new Error('恢复期间源文件变化，已取消恢复');
    checkDatabase(destination);
  } catch (error) {
    fs.rmSync(destination, { recursive: true, force: true });
    throw error;
  } finally { release(); }
}
