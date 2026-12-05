import { queryAll } from '../models/database';

const columns: [string, string, number, boolean?][] = [
  ['标题', 'title', 200, true], ['摘要', 'summary', 1000, true], ['详细内容', 'content', 50000, true],
  ['分类', 'category', 100], ['标签', 'tags', 500], ['比赛名称', 'competition_name', 100],
  ['奖项', 'award', 100], ['团队成员', 'team_members', 500], ['项目部门', 'project_department', 100], ['实际成效', 'outcomes', 5000],
];
const normalizeTitle = (title: string) => title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();

export function validateImport(data: any[]) {
  const errors: { row: number; field: string; message: string }[] = [];
  const known = new Set(queryAll('SELECT title, competition_year FROM innovations').map(item => JSON.stringify([normalizeTitle(item.title), item.competition_year])));
  const rows = data.map((item, index) => {
    const row: Record<string, any> = { row: index + 2 };
    const invalid = (field: string, message: string) => errors.push({ row: index + 2, field, message });
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      invalid('整行', '每行必须为字段对象'); return row;
    }
    for (const [label, key, limit, required] of columns) {
      const value = item[label];
      if (value == null || value === '') {
        row[key] = key === 'category' ? '其他' : required ? '' : null;
        if (required) invalid(label, '必填项不能为空');
      } else if (typeof value !== 'string' || value.length > limit || required && !value.trim()) {
        invalid(label, `须为${required ? '非空' : ''}文本，最多 ${limit} 字`); row[key] = null;
      } else row[key] = key === 'title' || key === 'category' ? value.trim() : value;
    }
    const sourceMap: Record<string, string> = { daily: 'daily', competition: 'competition', 日常创意: 'daily', 日常创新: 'daily', 创新大赛: 'competition' };
    const stageMap: Record<string, string> = { idea: 'idea', pilot: 'pilot', implemented: 'implemented', 构想: 'idea', 试点: 'pilot', 已落地: 'implemented', 已实施: 'implemented' };
    for (const [label, field, map] of [['来源', 'source_type', sourceMap], ['实施状态', 'implementation_status', stageMap]] as const) {
      const value = item[label];
      row[field] = null;
      if (value != null && value !== '') {
        if (typeof value !== 'string' || !Object.prototype.hasOwnProperty.call(map, value.trim())) invalid(label, '选项无效');
        else row[field] = map[value.trim()];
      }
    }
    const year = item['比赛年份'];
    row.competition_year = null;
    if (year != null && year !== '') {
      if ((typeof year !== 'number' && (typeof year !== 'string' || !/^\d{4}$/.test(year))) || !Number.isInteger(Number(year)) || Number(year) < 1900 || Number(year) > new Date().getFullYear() + 1) invalid('比赛年份', '须为有效的四位年份');
      else row.competition_year = Number(year);
    }
    if (row.source_type === 'competition' && !row.competition_year) invalid('比赛年份', '比赛成果必须填写年份');
    if (row.title) {
      const key = JSON.stringify([normalizeTitle(row.title), row.competition_year]);
      if (known.has(key)) invalid('标题', '同标题和年份的项目已存在或在文件中重复');
      known.add(key);
    }
    return row;
  });
  return { valid: errors.length === 0, rows, errors };
}
