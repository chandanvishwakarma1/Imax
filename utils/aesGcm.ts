// Minimal zero-dependency AES-256-GCM decryptor for React Native / Hermes runtimes
// where WebCrypto `SubtleCrypto` and `node:crypto` are unavailable.

const SBOX = new Uint8Array([
  0x63, 0x7c, 0x77, 0x7b, 0xf2, 0x6b, 0x6f, 0xc5, 0x30, 0x01, 0x67, 0x2b, 0xfe, 0xd7, 0xab, 0x76,
  0xca, 0x82, 0xc9, 0x7d, 0xfa, 0x59, 0x47, 0xf0, 0xad, 0xd4, 0xa2, 0xaf, 0x9c, 0xa4, 0x72, 0xc0,
  0xb7, 0xfd, 0x93, 0x26, 0x36, 0x3f, 0xf7, 0xcc, 0x34, 0xa5, 0xe5, 0xf1, 0x71, 0xd8, 0x31, 0x15,
  0x04, 0xc7, 0x23, 0xc3, 0x18, 0x96, 0x05, 0x9a, 0x07, 0x12, 0x80, 0xe2, 0xeb, 0x27, 0xb2, 0x75,
  0x09, 0x83, 0x2c, 0x1a, 0x1b, 0x6e, 0x5a, 0xa0, 0x52, 0x3b, 0xd6, 0xb3, 0x29, 0xe3, 0x2f, 0x84,
  0x53, 0xd1, 0x00, 0xed, 0x20, 0xfc, 0xb1, 0x5b, 0x6a, 0xcb, 0xbe, 0x39, 0x4a, 0x4c, 0x58, 0xcf,
  0xd0, 0xef, 0xaa, 0xfb, 0x43, 0x4d, 0x33, 0x85, 0x45, 0xf9, 0x02, 0x7f, 0x50, 0x3c, 0x9f, 0xa8,
  0x51, 0xa3, 0x40, 0x8f, 0x92, 0x9d, 0x38, 0xf5, 0xbc, 0xb6, 0xda, 0x21, 0x10, 0xff, 0xf3, 0xd2,
  0xcd, 0x0c, 0x13, 0xec, 0x5f, 0x97, 0x44, 0x17, 0xc4, 0xa7, 0x7e, 0x3d, 0x64, 0x5d, 0x19, 0x73,
  0x60, 0x81, 0x4f, 0xdc, 0x22, 0x2a, 0x90, 0x88, 0x46, 0xee, 0xb8, 0x14, 0xde, 0x5e, 0x0b, 0xdb,
  0xe0, 0x32, 0x3a, 0x0a, 0x49, 0x06, 0x24, 0x5c, 0xc2, 0xd3, 0xac, 0x62, 0x91, 0x95, 0xe4, 0x79,
  0xe7, 0xc8, 0x37, 0x6d, 0x8d, 0xd5, 0x4e, 0xa9, 0x6c, 0x56, 0xf4, 0xea, 0x65, 0x7a, 0xae, 0x08,
  0xba, 0x78, 0x25, 0x2e, 0x1c, 0xa6, 0xb4, 0xc6, 0xe8, 0xdd, 0x74, 0x1f, 0x4b, 0xbd, 0x8b, 0x8a,
  0x70, 0x3e, 0xb5, 0x66, 0x48, 0x03, 0xf6, 0x0e, 0x61, 0x35, 0x57, 0xb9, 0x86, 0xc1, 0x1d, 0x9e,
  0xe1, 0xf8, 0x98, 0x11, 0x69, 0xd9, 0x8e, 0x94, 0x9b, 0x1e, 0x87, 0xe9, 0xce, 0x55, 0x28, 0xdf,
  0x8c, 0xa1, 0x89, 0x0d, 0xbf, 0xe6, 0x42, 0x68, 0x41, 0x99, 0x2d, 0x0f, 0xb0, 0x54, 0xbb, 0x16,
]);

const RCON = [0x00, 0x01, 0x02, 0x04, 0x08, 0x10, 0x20, 0x40];

function xtime(a: number): number {
  return ((a << 1) ^ ((a & 0x80) !== 0 ? 0x1b : 0)) & 0xff;
}

function expandKey256(key: Uint8Array): Uint8Array {
  const w = new Uint8Array(240);
  w.set(key, 0);
  let bytesGenerated = 32;
  let rconIdx = 1;
  const temp = new Uint8Array(4);

  while (bytesGenerated < 240) {
    temp[0] = w[bytesGenerated - 4];
    temp[1] = w[bytesGenerated - 3];
    temp[2] = w[bytesGenerated - 2];
    temp[3] = w[bytesGenerated - 1];

    if (bytesGenerated % 32 === 0) {
      const t0 = temp[0];
      temp[0] = SBOX[temp[1]] ^ RCON[rconIdx++];
      temp[1] = SBOX[temp[2]];
      temp[2] = SBOX[temp[3]];
      temp[3] = SBOX[t0];
    } else if (bytesGenerated % 32 === 16) {
      temp[0] = SBOX[temp[0]];
      temp[1] = SBOX[temp[1]];
      temp[2] = SBOX[temp[2]];
      temp[3] = SBOX[temp[3]];
    }

    for (let i = 0; i < 4; i++) {
      w[bytesGenerated] = w[bytesGenerated - 32] ^ temp[i];
      bytesGenerated++;
    }
  }
  return w;
}

function aes256EncryptBlock(
  input: Uint8Array,
  expandedKey: Uint8Array,
  out: Uint8Array
): void {
  const s = new Uint8Array(16);
  for (let i = 0; i < 16; i++) s[i] = input[i] ^ expandedKey[i];

  for (let round = 1; round <= 14; round++) {
    for (let i = 0; i < 16; i++) s[i] = SBOX[s[i]];

    // ShiftRows
    let t = s[1];
    s[1] = s[5];
    s[5] = s[9];
    s[9] = s[13];
    s[13] = t;

    t = s[2];
    s[2] = s[10];
    s[10] = t;
    t = s[6];
    s[6] = s[14];
    s[14] = t;

    t = s[15];
    s[15] = s[11];
    s[11] = s[7];
    s[7] = s[3];
    s[3] = t;

    // MixColumns (skip on final round)
    if (round < 14) {
      for (let c = 0; c < 16; c += 4) {
        const a0 = s[c];
        const a1 = s[c + 1];
        const a2 = s[c + 2];
        const a3 = s[c + 3];
        const u = a0 ^ a1 ^ a2 ^ a3;
        s[c] ^= u ^ xtime(a0 ^ a1);
        s[c + 1] ^= u ^ xtime(a1 ^ a2);
        s[c + 2] ^= u ^ xtime(a2 ^ a3);
        s[c + 3] ^= u ^ xtime(a3 ^ a0);
      }
    }

    const rk = round * 16;
    for (let i = 0; i < 16; i++) s[i] ^= expandedKey[rk + i];
  }

  out.set(s, 0);
}

function gf128Mul(x: Uint8Array, y: Uint8Array): Uint8Array {
  const z = new Uint8Array(16);
  const v = new Uint8Array(y);
  for (let i = 0; i < 128; i++) {
    if ((x[i >> 3] & (0x80 >> (i & 7))) !== 0) {
      for (let j = 0; j < 16; j++) z[j] ^= v[j];
    }
    const lsb = (v[15] & 1) !== 0;
    for (let j = 15; j > 0; j--) {
      v[j] = ((v[j] >>> 1) | ((v[j - 1] & 1) << 7)) & 0xff;
    }
    v[0] = (v[0] >>> 1) & 0xff;
    if (lsb) v[0] ^= 0xe1;
  }
  return z;
}

function ghash(h: Uint8Array, ciphertext: Uint8Array): Uint8Array {
  let y: Uint8Array = new Uint8Array(16);
  const block = new Uint8Array(16);
  for (let pos = 0; pos < ciphertext.length; pos += 16) {
    block.fill(0);
    const len = Math.min(16, ciphertext.length - pos);
    for (let i = 0; i < len; i++) {
      block[i] = ciphertext[pos + i];
    }
    for (let i = 0; i < 16; i++) {
      block[i] ^= y[i];
    }
    y = gf128Mul(block, h);
  }
  // Length block (AAD len = 0 bits, CT len in bits in bytes 8..15 big-endian)
  block.fill(0);
  const bitLen = ciphertext.length * 8;
  const hi = Math.floor(bitLen / 0x100000000);
  const lo = bitLen >>> 0;
  block[8] = (hi >>> 24) & 0xff;
  block[9] = (hi >>> 16) & 0xff;
  block[10] = (hi >>> 8) & 0xff;
  block[11] = hi & 0xff;
  block[12] = (lo >>> 24) & 0xff;
  block[13] = (lo >>> 16) & 0xff;
  block[14] = (lo >>> 8) & 0xff;
  block[15] = lo & 0xff;
  for (let i = 0; i < 16; i++) block[i] ^= y[i];
  return gf128Mul(block, h);
}

const B64_LOOKUP = (() => {
  const table = new Int16Array(128).fill(-1);
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let i = 0; i < chars.length; i++) table[chars.charCodeAt(i)] = i;
  return table;
})();

function decodeBase64Url(input: string): Uint8Array {
  const clean = input.trim().replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let p = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_LOOKUP[clean.charCodeAt(i)] ?? 0;
    const b = B64_LOOKUP[clean.charCodeAt(i + 1)] ?? 0;
    const c = i + 2 < clean.length ? B64_LOOKUP[clean.charCodeAt(i + 2)] : -1;
    const d = i + 3 < clean.length ? B64_LOOKUP[clean.charCodeAt(i + 3)] : -1;
    out[p++] = (a << 2) | (b >> 4);
    if (c !== -1) out[p++] = ((b & 15) << 4) | (c >> 2);
    if (d !== -1) out[p++] = ((c & 3) << 6) | d;
  }
  return out.subarray(0, p);
}

function bytesToUtf8(bytes: Uint8Array): string {
  if (typeof TextDecoder !== 'undefined') {
    return new TextDecoder().decode(bytes);
  }
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

export function hexToUint8Array(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Decrypts a base64url token containing `12-byte IV || ciphertext || 16-byte GCM tag`.
 * Returns `null` if authentication tag verification fails.
 */
export function decryptAes256GcmBase64Url(
  b64Url: string,
  keyBytes: Uint8Array
): string | null {
  const payload = decodeBase64Url(b64Url);
  if (payload.length < 28) return null;

  const iv = payload.subarray(0, 12);
  const tag = payload.subarray(payload.length - 16);
  const ct = payload.subarray(12, payload.length - 16);
  const expanded = expandKey256(keyBytes);

  const zero = new Uint8Array(16);
  const h = new Uint8Array(16);
  aes256EncryptBlock(zero, expanded, h);

  const counter = new Uint8Array(16);
  counter.set(iv, 0);
  counter[15] = 1;

  const eky0 = new Uint8Array(16);
  aes256EncryptBlock(counter, expanded, eky0);

  const s = ghash(h, ct);
  let diff = 0;
  for (let i = 0; i < 16; i++) {
    diff |= (s[i] ^ eky0[i]) ^ tag[i];
  }
  if (diff !== 0) return null;

  const out = new Uint8Array(ct.length);
  const keystream = new Uint8Array(16);
  let blockNo = 2;

  for (let pos = 0; pos < ct.length; pos += 16) {
    counter[12] = (blockNo >>> 24) & 0xff;
    counter[13] = (blockNo >>> 16) & 0xff;
    counter[14] = (blockNo >>> 8) & 0xff;
    counter[15] = blockNo & 0xff;
    blockNo++;

    aes256EncryptBlock(counter, expanded, keystream);
    const len = Math.min(16, ct.length - pos);
    for (let i = 0; i < len; i++) {
      out[pos + i] = ct[pos + i] ^ keystream[i];
    }
  }

  return bytesToUtf8(out);
}
