import fs from 'fs';
import path from 'path';
import os from 'os';
import { randomUUID } from 'crypto';

const LOCKED_MESSAGE = '数据目录已锁定：属主进程仍在运行，或锁记录无法核实；请先停止应用及其他维护进程';

function ownerIsAlive(pid: unknown): boolean {
  if (typeof pid !== 'number' || !Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (error: any) { return error.code === 'EPERM'; }
}

// 强杀进程不会触发 exit 清理，锁会遗留；只有同机且属主确已退出时才判定为残留。
function staleLockContent(lock: string): string | undefined {
  let raw: string;
  try { raw = fs.readFileSync(lock, 'utf8'); }
  catch { return undefined; }
  if (raw.trim() === '') return raw;
  let owner: any;
  try { owner = JSON.parse(raw); }
  catch { return undefined; }
  if (owner?.host !== os.hostname()) return undefined;
  return ownerIsAlive(owner?.pid) ? undefined : raw;
}

export function acquireDataLock(directory: string): () => void {
  const lock = path.join(directory, '.writer.lock');
  const owner = JSON.stringify({ pid: process.pid, host: os.hostname(), nonce: randomUUID(), createdAt: new Date().toISOString() });
  let descriptor: number;
  try { descriptor = fs.openSync(lock, 'wx', 0o600); }
  catch (error: any) {
    if (error.code !== 'EEXIST') throw error;
    const stale = staleLockContent(lock);
    if (stale === undefined) throw new Error(LOCKED_MESSAGE);
    fs.unlinkSync(lock);
    try { descriptor = fs.openSync(lock, 'wx', 0o600); }
    catch (retry: any) {
      if (retry.code === 'EEXIST') throw new Error(LOCKED_MESSAGE);
      throw retry;
    }
    console.warn(`[dataLock] 残留锁的属主进程已退出，自动接管（原记录：${stale.trim() || '空'}）`);
  }
  try { fs.writeFileSync(descriptor, owner); fs.fsyncSync(descriptor); }
  catch (error) { fs.closeSync(descriptor); fs.unlinkSync(lock); throw error; }
  fs.closeSync(descriptor);
  if (fs.readFileSync(lock, 'utf8') !== owner) throw new Error(LOCKED_MESSAGE);
  let released = false;
  const release = () => {
    if (released) return;
    if (fs.existsSync(lock) && fs.readFileSync(lock, 'utf8') === owner) fs.unlinkSync(lock);
    released = true;
    process.removeListener('exit', onExit);
  };
  const onExit = () => { try { release(); } catch { /* A stale lock is safer than another writer. */ } };
  process.once('exit', onExit);
  return release;
}
