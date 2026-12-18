const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function stripControlChars(value: string): string {
  let result = '';
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    // Keep tab (0x09) and newline (0x0A); strip 0x00-0x08, 0x0B-0x1F, and DEL (0x7F)
    const isAllowedControl = code === 0x09 || code === 0x0a;
    const isControl = code <= 0x1f || code === 0x7f;
    if (!isControl || isAllowedControl) {
      result += value[i] ?? '';
    }
  }
  return result;
}

export function hasForbiddenKeys(obj: unknown, seen = new WeakSet<object>()): boolean {
  if (obj === null || typeof obj !== 'object') {
    return false;
  }

  if (seen.has(obj)) {
    return false;
  }
  seen.add(obj);

  if (Array.isArray(obj)) {
    return obj.some((item) => hasForbiddenKeys(item, seen));
  }

  const record = obj as Record<string, unknown>;
  for (const key of Object.keys(record)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return true;
    }
    if (hasForbiddenKeys(record[key], seen)) {
      return true;
    }
  }

  return false;
}
