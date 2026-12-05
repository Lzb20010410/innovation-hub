import fs from 'fs';
import path from 'path';
import os from 'os';
import { randomUUID } from 'crypto';

export function acquireDataLock(directory: string): () => void {
  const lock = path.join(directory, '.writer.lock');
  const owner = JSON.stringify({ pid: process.pid, host: os.hostname(), nonce: randomUUID(), createdAt: new Date().toISOString() });
  let descriptor: number;
  try { descriptor = fs.openSync(lock, 'wx', 0o600); }
  catch (error: any) {
    if (error.code === 'EEXIST') throw new Error('数据目录已锁定，请先停止应用及其他维护进程；异常退出遗留的锁需人工核实后清理');
    throw error;
  }
  try { fs.writeFileSync(descriptor, owner); fs.fsyncSync(descriptor); }
  catch (error) { fs.closeSync(descriptor); fs.unlinkSync(lock); throw error; }
  fs.closeSync(descriptor);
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
