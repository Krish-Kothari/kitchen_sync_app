/**
 * Generates an RFC 4122 version 4 UUID string without requiring native crypto polyfills.
 */
export function generateIdempotencyKey(prefix = 'join') {
  const hex = '0123456789abcdef';
  let uuid = '';
  for (let i = 0; i < 36; i += 1) {
    if (i === 8 || i === 13 || i === 18 || i === 23) {
      uuid += '-';
    } else if (i === 14) {
      uuid += '4';
    } else if (i === 19) {
      uuid += hex[(Math.floor(Math.random() * 16) & 0x3) | 0x8];
    } else {
      uuid += hex[Math.floor(Math.random() * 16)];
    }
  }
  return `${prefix}_${uuid}`;
}
