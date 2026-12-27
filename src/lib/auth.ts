import type { AuthKdf, AutoLockMinutes, LocalAuthRecord } from '../types/vault';

const SUBTLE_ITERATIONS = 210_000;
const JS_FALLBACK_ITERATIONS = 50_000;
const SALT_BYTES = 16;
const DERIVED_BYTES = 32;

const LOGIN_ID_PATTERN = /^[a-zA-Z0-9._@-]+$/;
const textEncoder = new TextEncoder();

export function normalizeLoginId(raw: string): string {
  return raw.trim();
}

export function validateLoginId(raw: string): string | null {
  const value = normalizeLoginId(raw);
  if (value.length < 3) {
    return 'Login ID must be at least 3 characters.';
  }
  if (value.length > 48) {
    return 'Login ID must be 48 characters or fewer.';
  }
  if (!LOGIN_ID_PATTERN.test(value)) {
    return 'Use letters, numbers, dots, underscores, hyphens, or @ only.';
  }
  return null;
}

export function validatePassword(password: string): string | null {
  if (password.length < 6) {
    return 'Password must be at least 6 characters.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  return null;
}

export interface PasswordStrength {
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
}

export function getPasswordStrength(password: string): PasswordStrength {
  if (!password) return { score: 0, label: '' };
  let points = 0;
  if (password.length >= 6) points += 1;
  if (password.length >= 10) points += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) points += 1;
  if (/\d/.test(password)) points += 1;
  if (/[^a-zA-Z0-9]/.test(password)) points += 1;

  if (points <= 1) return { score: 1, label: 'Weak' };
  if (points === 2) return { score: 2, label: 'Fair' };
  if (points === 3) return { score: 3, label: 'Good' };
  return { score: 4, label: 'Strong' };
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function hexToBytes(hex: string): Uint8Array {
  const len = Math.floor(hex.length / 2);
  const out = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function randomBytes(length: number): Uint8Array {
  const out = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(out);
    return out;
  }
  throw new Error('Secure random generator is unavailable in this browser.');
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function constantTimeEqualStrings(a: string, b: string): boolean {
  const maxLen = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < maxLen; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

// Pure-TypeScript FIPS 180-4 SHA-256 + RFC 2898 PBKDF2 fallback
// Used only when crypto.subtle is unavailable (e.g. non-HTTPS LAN or restricted file:// browsers).
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256(message: Uint8Array): Uint8Array {
  const bitLen = message.length * 8;
  const paddedLen = Math.ceil((message.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(message);
  padded[message.length] = 0x80;
  const view = new DataView(padded.buffer);
  const highBits = Math.floor(bitLen / 0x100000000);
  const lowBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, highBits, false);
  view.setUint32(paddedLen - 4, lowBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  const digest = new Uint8Array(32);
  const out = new DataView(digest.buffer);
  out.setUint32(0, h0, false);
  out.setUint32(4, h1, false);
  out.setUint32(8, h2, false);
  out.setUint32(12, h3, false);
  out.setUint32(16, h4, false);
  out.setUint32(20, h5, false);
  out.setUint32(24, h6, false);
  out.setUint32(28, h7, false);
  return digest;
}

function hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array {
  const blockSize = 64;
  const k = key.length > blockSize ? sha256(key) : key;
  const ipad = new Uint8Array(blockSize + message.length);
  const opad = new Uint8Array(blockSize + 32);
  for (let i = 0; i < blockSize; i += 1) {
    const byte = i < k.length ? k[i] : 0;
    ipad[i] = byte ^ 0x36;
    opad[i] = byte ^ 0x5c;
  }
  ipad.set(message, blockSize);
  const inner = sha256(ipad);
  opad.set(inner, blockSize);
  return sha256(opad);
}

function jsPbkdf2Sha256(passwordBytes: Uint8Array, saltBytes: Uint8Array, iterations: number): Uint8Array {
  // DERIVED_BYTES === 32 === SHA-256 block output, so only block index 1 is needed.
  const firstInput = new Uint8Array(saltBytes.length + 4);
  firstInput.set(saltBytes);
  firstInput[saltBytes.length + 3] = 1;

  let u = hmacSha256(passwordBytes, firstInput);
  const t = new Uint8Array(u);
  for (let i = 1; i < iterations; i += 1) {
    u = hmacSha256(passwordBytes, u);
    for (let j = 0; j < t.length; j += 1) {
      t[j] ^= u[j];
    }
  }
  return t;
}

function hasSubtleCrypto(): boolean {
  return (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.subtle !== 'undefined' &&
    typeof globalThis.crypto.subtle.importKey === 'function' &&
    typeof globalThis.crypto.subtle.deriveBits === 'function'
  );
}

async function deriveKey(
  password: string,
  salt: Uint8Array,
  kdf: AuthKdf,
  iterations: number
): Promise<Uint8Array> {
  const passwordBytes = textEncoder.encode(password);
  if (kdf === 'subtle-pbkdf2' && hasSubtleCrypto()) {
    const baseKey = await globalThis.crypto.subtle.importKey(
      'raw',
      passwordBytes,
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await globalThis.crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt as BufferSource,
        iterations,
        hash: 'SHA-256',
      },
      baseKey,
      DERIVED_BYTES * 8
    );
    return new Uint8Array(bits);
  }
  return jsPbkdf2Sha256(passwordBytes, salt, iterations);
}

export async function createLocalAuthRecord(
  rawLoginId: string,
  password: string,
  autoLockMinutes: AutoLockMinutes = 0,
  existingCreatedAt?: number
): Promise<LocalAuthRecord> {
  const loginId = normalizeLoginId(rawLoginId);
  const loginError = validateLoginId(loginId);
  if (loginError) throw new Error(loginError);

  const passwordError = validatePassword(password);
  if (passwordError) throw new Error(passwordError);

  const useSubtle = hasSubtleCrypto();
  const kdf: AuthKdf = useSubtle ? 'subtle-pbkdf2' : 'js-pbkdf2';
  const iterations = useSubtle ? SUBTLE_ITERATIONS : JS_FALLBACK_ITERATIONS;
  const salt = randomBytes(SALT_BYTES);
  const hash = await deriveKey(password, salt, kdf, iterations);
  const now = Date.now();

  return {
    id: 'primary',
    loginId,
    loginIdKey: loginId.toLowerCase(),
    saltHex: bytesToHex(salt),
    hashHex: bytesToHex(hash),
    kdf,
    iterations,
    autoLockMinutes,
    failedAttempts: 0,
    lockedUntil: 0,
    createdAt: existingCreatedAt ?? now,
    updatedAt: now,
  };
}

export async function verifyPasswordAgainstRecord(
  record: LocalAuthRecord,
  password: string
): Promise<boolean> {
  if (record.kdf === 'subtle-pbkdf2' && !hasSubtleCrypto()) {
    // Allow fallback verification with exact same PBKDF2-HMAC-SHA-256 parameters.
    const salt = hexToBytes(record.saltHex);
    const derived = jsPbkdf2Sha256(textEncoder.encode(password), salt, record.iterations);
    return constantTimeEqual(derived, hexToBytes(record.hashHex));
  }
  const salt = hexToBytes(record.saltHex);
  const derived = await deriveKey(password, salt, record.kdf, record.iterations);
  return constantTimeEqual(derived, hexToBytes(record.hashHex));
}

export function verifyLoginIdAgainstRecord(record: LocalAuthRecord, rawLoginId: string): boolean {
  const candidate = normalizeLoginId(rawLoginId).toLowerCase();
  return constantTimeEqualStrings(candidate, record.loginIdKey);
}

export function getLockoutDurationMs(failedAttempts: number): number {
  if (failedAttempts < 5) return 0;
  if (failedAttempts === 5) return 30_000;
  if (failedAttempts === 6) return 60_000;
  if (failedAttempts === 7) return 120_000;
  return 5 * 60_000;
}

export function formatCooldown(seconds: number): string {
  const safe = Math.max(1, Math.ceil(seconds));
  if (safe < 60) return `${safe}s`;
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return rem === 0 ? `${mins}m` : `${mins}m ${rem}s`;
}
