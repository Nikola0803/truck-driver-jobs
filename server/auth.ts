import jwt from "jsonwebtoken";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXPIRES_IN = "30d";

// Values that have been published (in this public repo's code, in
// .env.example, or in a project zip that was once committed). A server that
// still uses one of these lets anyone sign their own login token, so they are
// never accepted as the signing secret.
const PUBLIC_SECRETS = new Set([
  "tdj-local-secret-change-in-production",
  "change-me-to-a-long-random-string",
]);

// Same DATA_DIR rule as server/db.ts, so the generated secret lives next to
// app.db on the server's persistent disk.
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, "data");
const SECRET_FILE = path.join(DATA_DIR, ".jwt-secret");

/**
 * Uses JWT_SECRET when it is set to something private. Otherwise (unset, or
 * one of the published values) it uses a random secret kept in
 * DATA_DIR/.jwt-secret, creating it on first start. Switching to a new
 * secret signs everyone out once; nothing else changes.
 */
function resolveSecret(): string {
  const fromEnv = process.env.JWT_SECRET?.trim();
  if (fromEnv && !PUBLIC_SECRETS.has(fromEnv) && fromEnv.length >= 32) return fromEnv;

  if (fromEnv) {
    console.warn(
      "⚠️  JWT_SECRET is a published or too-short value, so it is ignored. " +
      "Using the generated secret in DATA_DIR/.jwt-secret instead."
    );
  }

  try {
    const saved = fs.readFileSync(SECRET_FILE, "utf-8").trim();
    if (saved.length >= 32) return saved;
  } catch { /* not created yet */ }

  const generated = randomBytes(48).toString("hex");
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(SECRET_FILE, generated + "\n", { mode: 0o600 });
  console.warn("🔑 Generated a new login signing secret in DATA_DIR/.jwt-secret (everyone signs in again once).");
  return generated;
}

const JWT_SECRET = resolveSecret();

export interface TokenPayload {
  sub: string;   // user id
  email: string;
  is_admin: boolean;
  iat?: number;
  exp?: number;
}

export function signToken(payload: Omit<TokenPayload, "iat" | "exp">): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: EXPIRES_IN, algorithm: "HS256" });
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] }) as TokenPayload;
  } catch {
    return null;
  }
}

export function extractToken(authHeader: string | undefined): string | null {
  if (!authHeader?.startsWith("Bearer ")) return null;
  return authHeader.slice(7).trim() || null;
}

// ── Signed links ─────────────────────────────────────────────────────────
// Short HMAC tokens for things a visitor does without logging in (finishing
// a job-match application, unsubscribing from alerts), so nobody can act on
// someone else's lead or alerts just by guessing an id or an email.

export function signValue(purpose: string, value: string): string {
  return createHmac("sha256", JWT_SECRET).update(`${purpose}:${value}`).digest("base64url").slice(0, 32);
}

export function checkSignedValue(purpose: string, value: string, token: unknown): boolean {
  if (typeof token !== "string" || !token) return false;
  const expected = Buffer.from(signValue(purpose, value));
  const given = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Passwords that are published in this public repo (the old seed default).
// A login with one of these is refused until the password is changed with
// `npm run user:set-password -- <email>` on the server.
const PUBLIC_PASSWORDS = new Set(["TDJadmin2026!"]);

export function isPublicPassword(password: string): boolean {
  return PUBLIC_PASSWORDS.has(password);
}
