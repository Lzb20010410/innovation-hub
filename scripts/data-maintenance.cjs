const path = require('node:path');
const fs = require('node:fs');
const modulePath = path.resolve(__dirname, '../server/dist/utils/backup.js');
const [command, source, destination] = process.argv.slice(2);
(async () => {
  if (!['backup', 'verify', 'restore'].includes(command) || !source || (command !== 'verify' && !destination)) {
    throw new Error('用法：node scripts/data-maintenance.cjs backup <数据目录> <新备份目录> | verify <备份目录> | restore <备份目录> <新数据目录>');
  }
  if (!fs.existsSync(modulePath)) throw new Error('请先运行 npm --prefix server run build');
  const { backupData, verifyBackup, restoreData } = require(modulePath);
  if (command === 'backup') await backupData(path.resolve(source), path.resolve(destination));
  if (command === 'verify') await verifyBackup(path.resolve(source));
  if (command === 'restore') await restoreData(path.resolve(source), path.resolve(destination));
  console.log(command === 'verify' ? '备份数据库、附件和校验值均通过检查' : `已完成 ${command}：${path.resolve(destination)}`);
  if (command === 'restore') console.log('尚未切换运行数据。验收新目录后再设置 DATA_DIR；重新开放前必须更换 JWT_SECRET，避免旧备份恢复历史会话。');
})().catch(error => { console.error(error.message); process.exitCode = 1; });
