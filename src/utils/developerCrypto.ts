const DEV_GATE_SALT = "af-faktur::denuda::dev-gate::v1";
const DEV_GATE_ITERATIONS = 50000;
const DEFAULT_DEV_PIN_HASH =
  "3e2d153f04eb46c51d10dd3ffa9ba1f53e11d652eb2600724616ce50a77c1d14";

const SAFE_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function utf8ToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

// Pure-JS SHA-256 fallback for environments where window.crypto.subtle is unavailable (e.g. non-HTTPS LAN)
const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

function sha256Bytes(data: Uint8Array): Uint8Array {
  const len = data.length;
  const bitLenHi = Math.floor((len * 8) / 0x100000000);
  const bitLenLo = (len * 8) >>> 0;
  const paddedLen = Math.ceil((len + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(data);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, bitLenHi, false);
  view.setUint32(paddedLen - 4, bitLenLo, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const W = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      W[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K256[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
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

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  for (let i = 0; i < 8; i++) {
    outView.setUint32(i * 4, H[i], false);
  }
  return out;
}

function hmacSha256(keyBytes: Uint8Array, msgBytes: Uint8Array): Uint8Array {
  const blockSize = 64;
  const k = keyBytes.length > blockSize ? sha256Bytes(keyBytes) : keyBytes;
  const ipad = new Uint8Array(blockSize + msgBytes.length);
  const opad = new Uint8Array(blockSize + 32);

  for (let i = 0; i < blockSize; i++) {
    const kb = i < k.length ? k[i] : 0;
    ipad[i] = kb ^ 0x36;
    opad[i] = kb ^ 0x5c;
  }
  ipad.set(msgBytes, blockSize);
  const inner = sha256Bytes(ipad);
  opad.set(inner, blockSize);
  return sha256Bytes(opad);
}

function pbkdf2Sha256Fallback(
  password: string,
  salt: string,
  iterations: number
): string {
  const passBytes = utf8ToBytes(password);
  const saltBytes = utf8ToBytes(salt);
  const block = new Uint8Array(saltBytes.length + 4);
  block.set(saltBytes, 0);
  block[saltBytes.length] = 0;
  block[saltBytes.length + 1] = 0;
  block[saltBytes.length + 2] = 0;
  block[saltBytes.length + 3] = 1;

  let u = hmacSha256(passBytes, block);
  const t = new Uint8Array(u);
  for (let i = 1; i < iterations; i++) {
    u = hmacSha256(passBytes, u);
    for (let j = 0; j < 32; j++) {
      t[j] ^= u[j];
    }
  }
  return bytesToHex(t);
}

export async function hashDeveloperPin(pin: string): Promise<string> {
  const normalized = pin.trim();
  if (typeof window !== "undefined" && window.crypto?.subtle) {
    try {
      const keyMaterial = await window.crypto.subtle.importKey(
        "raw",
        utf8ToBytes(normalized).buffer as ArrayBuffer,
        { name: "PBKDF2" },
        false,
        ["deriveBits"]
      );
      const bits = await window.crypto.subtle.deriveBits(
        {
          name: "PBKDF2",
          salt: utf8ToBytes(DEV_GATE_SALT).buffer as ArrayBuffer,
          iterations: DEV_GATE_ITERATIONS,
          hash: "SHA-256",
        },
        keyMaterial,
        256
      );
      return bytesToHex(new Uint8Array(bits));
    } catch {
      return pbkdf2Sha256Fallback(normalized, DEV_GATE_SALT, DEV_GATE_ITERATIONS);
    }
  }
  return pbkdf2Sha256Fallback(normalized, DEV_GATE_SALT, DEV_GATE_ITERATIONS);
}

export async function verifyDeveloperPin(
  pin: string,
  customPinHash?: string | null
): Promise<boolean> {
  const candidate = await hashDeveloperPin(pin);
  const expected = customPinHash && customPinHash.trim() ? customPinHash.trim() : DEFAULT_DEV_PIN_HASH;
  return constantTimeEqual(candidate, expected);
}

export function normalizeActivationCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

function randomChars(count: number): string {
  const arr = new Uint8Array(count);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < count; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = "";
  for (let i = 0; i < count; i++) {
    out += SAFE_CODE_ALPHABET[arr[i] % SAFE_CODE_ALPHABET.length];
  }
  return out;
}

export function generateActivationCodeString(prefix = "AF"): string {
  const cleanPrefix = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6) || "AF";
  return `${cleanPrefix}-${randomChars(4)}-${randomChars(4)}-${randomChars(4)}`;
}

const APP_AUTH_ITERATIONS = 50000;
const APP_AUTH_DOMAIN = "af-faktur::app-login::v1::";

export function generateAuthSalt(byteLength = 16): string {
  const arr = new Uint8Array(byteLength);
  if (typeof window !== "undefined" && window.crypto?.getRandomValues) {
    window.crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < byteLength; i++) {
      arr[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytesToHex(arr);
}

export async function hashAppLoginPassword(
  password: string,
  salt: string
): Promise<string> {
  const effectiveSalt = `${APP_AUTH_DOMAIN}${salt}`;
  if (typeof window !== "undefined" && window.crypto?.subtle) {
    try {
      const keyMaterial = await window.crypto.subtle.importKey(
        "raw",
        utf8ToBytes(password).buffer as ArrayBuffer,
        { name: "PBKDF2" },
        false,
        ["deriveBits"]
      );
      const bits = await window.crypto.subtle.deriveBits(
        {
          name: "PBKDF2",
          salt: utf8ToBytes(effectiveSalt).buffer as ArrayBuffer,
          iterations: APP_AUTH_ITERATIONS,
          hash: "SHA-256",
        },
        keyMaterial,
        256
      );
      return bytesToHex(new Uint8Array(bits));
    } catch {
      return pbkdf2Sha256Fallback(password, effectiveSalt, APP_AUTH_ITERATIONS);
    }
  }
  return pbkdf2Sha256Fallback(password, effectiveSalt, APP_AUTH_ITERATIONS);
}

export async function verifyAppLoginPassword(
  password: string,
  salt: string | null | undefined,
  expectedHash: string | null | undefined
): Promise<boolean> {
  if (!salt || !expectedHash) return false;
  const candidate = await hashAppLoginPassword(password, salt);
  return constantTimeEqual(candidate, expectedHash.trim());
}

