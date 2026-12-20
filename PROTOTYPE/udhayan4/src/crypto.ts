import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  scryptSync,
  sign,
  timingSafeEqual,
  verify,
  type KeyObject,
} from "node:crypto";

export interface ProviderKeyPair {
  kid: string;
  publicKey: KeyObject;
  privateKey: KeyObject;
  publicJwk: Record<string, unknown>;
}

export function createProviderKeyPair(kid = "csi-ed25519-1"): ProviderKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const exported = publicKey.export({ format: "jwk" }) as Record<string, unknown>;
  return {
    kid,
    publicKey,
    privateKey,
    publicJwk: {
      ...exported,
      kid,
      use: "sig",
      alg: "EdDSA",
    },
  };
}

export function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64url");
}

export function base64UrlDecode(input: string): Buffer {
  return Buffer.from(input, "base64url");
}

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("hex");
}

export function sha256Base64Url(input: string): string {
  return createHash("sha256").update(input, "utf8").digest("base64url");
}

export function randomToken(bytes = 24): string {
  return randomBytes(bytes).toString("base64url");
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

/**
 * Deterministic canonical JSON stringify (sorted keys) so detached JWS signatures
 * verify cleanly across runtimes.
 */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function signPayloadEd25519(payload: unknown, keys: ProviderKeyPair): string {
  const data = Buffer.from(canonicalJson(payload), "utf8");
  return sign(null, data, keys.privateKey).toString("base64url");
}

export function verifyPayloadEd25519(
  payload: unknown,
  signatureB64Url: string,
  publicKey: KeyObject,
): boolean {
  const data = Buffer.from(canonicalJson(payload), "utf8");
  return verify(null, data, publicKey, base64UrlDecode(signatureB64Url));
}

export interface AccessTokenClaims {
  sub: string;
  iss: string;
  jti: string;
  scope: string;
  iat: number;
  exp: number;
  client_id: string;
}

export function signJwtEdDsa(claims: AccessTokenClaims, keys: ProviderKeyPair): string {
  const header = base64UrlEncode(JSON.stringify({ alg: "EdDSA", typ: "JWT", kid: keys.kid }));
  const body = base64UrlEncode(JSON.stringify(claims));
  const signingInput = Buffer.from(`${header}.${body}`, "utf8");
  const sig = sign(null, signingInput, keys.privateKey).toString("base64url");
  return `${header}.${body}.${sig}`;
}

export function verifyJwtEdDsa(token: string, publicKey: KeyObject): AccessTokenClaims | null {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, bodyB64, sigB64] = parts;
  try {
    const header = JSON.parse(base64UrlDecode(headerB64).toString("utf8")) as { alg?: string };
    if (header.alg !== "EdDSA") return null;
    const valid = verify(
      null,
      Buffer.from(`${headerB64}.${bodyB64}`, "utf8"),
      publicKey,
      base64UrlDecode(sigB64),
    );
    if (!valid) return null;
    return JSON.parse(base64UrlDecode(bodyB64).toString("utf8")) as AccessTokenClaims;
  } catch {
    return null;
  }
}

export function verifyPkceS256(codeVerifier: string, expectedChallenge: string): boolean {
  if (!codeVerifier || codeVerifier.length < 43 || codeVerifier.length > 128) {
    return false;
  }
  const actual = Buffer.from(sha256Base64Url(codeVerifier), "utf8");
  const expected = Buffer.from(expectedChallenge, "utf8");
  if (actual.length !== expected.length) return false;
  return timingSafeEqual(actual, expected);
}
