export function validUsername(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_.-]{3,50}$/.test(value);
}

export function profileInput(body: any, previous?: any): { display_name: string; email: string | null; department: string | null } | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const result: any = {};
  for (const [field, limit] of Object.entries({ display_name: 100, email: 254, department: 100 })) {
    if (body[field] === undefined) { result[field] = previous?.[field] ?? (field === 'display_name' ? '' : null); continue; }
    if (typeof body[field] !== 'string') return null;
    const value = body[field].trim();
    if (value.length > limit || field === 'display_name' && !value) return null;
    if (field === 'email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return null;
    result[field] = value || null;
  }
  return result.display_name ? result : null;
}
