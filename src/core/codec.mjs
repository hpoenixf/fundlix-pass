import { createHash } from 'node:crypto';

export function fail(code) {
  throw Object.assign(new Error(code), { code });
}
export function requireThat(condition, code = 'PASS_INVALID_RECORD') {
  if (!condition) fail(code);
}

export const object = (value) =>
  value !== null &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

export function exact(value, fields, code = 'PASS_INVALID_RECORD') {
  requireThat(
    object(value) &&
      Object.keys(value).length === fields.length &&
      fields.every((key) => Object.hasOwn(value, key)),
    code
  );
}

export const hash = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/u.test(value);
export const integer = (value, min, max) =>
  Number.isSafeInteger(value) && value >= min && value <= max;

// Restricted canonical JSON, not a general JSON canonicalization standard.
// Domain numbers are safe integers and money is an unsigned decimal string.
export function canonical(value) {
  function visit(v) {
    if (v === null || typeof v === 'boolean') return v;
    if (typeof v === 'string') {
      requireThat(v.isWellFormed(), 'PASS_INVALID_JSON');
      return v;
    }
    if (typeof v === 'number') {
      requireThat(Number.isSafeInteger(v) && !Object.is(v, -0), 'PASS_INVALID_JSON');
      return v;
    }
    if (Array.isArray(v)) {
      requireThat(
        Object.keys(v).length === v.length &&
          Array.from({ length: v.length }, (_, i) => Object.hasOwn(v, i)).every(Boolean),
        'PASS_INVALID_JSON'
      );
      return v.map(visit);
    }
    requireThat(object(v), 'PASS_INVALID_JSON');
    return Object.fromEntries(
      Object.keys(v)
        .sort()
        .map((key) => [key, visit(v[key])])
    );
  }
  return JSON.stringify(visit(value));
}

export const sha256 = (value) => createHash('sha256').update(value).digest('hex');
export const digest = (value) => sha256(canonical(value));
export const same = (a, b) => canonical(a) === canonical(b);

// JSON.parse validates the grammar but silently keeps only the last value of
// a repeated object member. Scan the already-valid source, respecting string
// escapes and object/array nesting, and compare decoded member names per object.
// Ordinary JSON whitespace, escaping, number syntax and repeated names in
// *different* objects remain valid; a duplicate in one object is ambiguous.
function uniqueJsonMembers(source, code) {
  const stack = [];
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '{' || c === '[') stack.push(c === '{' ? new Set() : null);
    else if (c === '}' || c === ']') stack.pop();
    else if (c === '"') {
      const start = i;
      // The preceding JSON.parse has already validated these string bounds.
      while (source[++i] !== '"') {
        if (source[i] === '\\') i++;
      }
      let next = i + 1;
      while (/[ \t\r\n]/u.test(source[next] ?? '')) next++;
      if (source[next] === ':') {
        const names = stack.at(-1);
        const name = JSON.parse(source.slice(start, i + 1));
        requireThat(names instanceof Set && !names.has(name), code);
        names.add(name);
      }
    }
  }
}

export function parseJson(bytes, maxBytes, code = 'PASS_INVALID_JSON') {
  requireThat(bytes instanceof Uint8Array && bytes.length <= maxBytes, code);
  try {
    const source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const parsed = JSON.parse(source);
    uniqueJsonMembers(source, code);
    return parsed;
  } catch {
    fail(code);
  }
}

export const publicCode = (error, fallback = 'PASS_INTERNAL_ERROR') =>
  typeof error?.code === 'string' && /^PASS_[A-Z_]+$/u.test(error.code) ? error.code : fallback;
