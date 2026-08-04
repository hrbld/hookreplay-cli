import { createHmac, timingSafeEqual } from 'node:crypto';

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortValue(item));
  }
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      sorted[key] = sortValue(source[key]);
    }
    return sorted;
  }
  return value;
}

export function canonicalBody(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  return JSON.stringify(sortValue(value));
}

export function signPayload(secret: string, body: string): string {
  const digest = createHmac('sha256', secret).update(body, 'utf8').digest('hex');
  return `sha256=${digest}`;
}

export function verifySignature(secret: string, body: string, header: string): boolean {
  const expected = Buffer.from(signPayload(secret, body));
  const actual = Buffer.from(header.trim());
  if (expected.length !== actual.length) {
    return false;
  }
  return timingSafeEqual(expected, actual);
}
