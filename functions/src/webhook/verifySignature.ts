import * as crypto from 'crypto';
import * as functions from 'firebase-functions';

export function verifyHottok(provided: string | undefined): boolean {
  const expected: string = functions.config().hotmart?.hottok ?? '';
  if (!provided || !expected) return false;

  const a = Buffer.from(provided);
  const b = Buffer.from(expected);

  if (a.length !== b.length) {
    // Pad to same length to avoid length leak, but return false regardless
    const maxLen = Math.max(a.length, b.length);
    const paddedA = Buffer.alloc(maxLen);
    const paddedB = Buffer.alloc(maxLen);
    a.copy(paddedA);
    b.copy(paddedB);
    crypto.timingSafeEqual(paddedA, paddedB);
    return false;
  }

  return crypto.timingSafeEqual(a, b);
}
