import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import type { RequestHandler } from "express";
import { SignJWT, jwtVerify } from "jose";
import type { Pool } from "pg";
import { z } from "zod";

const credentials = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(8).max(256),
});
const registration = credentials.extend({
  name: z.string().trim().min(1).max(100).optional(),
});
const sessionInput = z.object({
  refreshToken: z.string().regex(/^[\w-]{43}$/),
});
const digest = (token: string) =>
  createHash("sha256").update(token).digest("hex");
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(
      password,
      salt,
      64,
      { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
}

export function authControllers(db: Pool, secret: string) {
  const key = Buffer.from(secret);
  if (key.length < 32) throw new Error("JWT_SECRET must be at least 32 bytes");
  function sign(userId: string, sessionId: string) {
    return new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(key);
  }
  const signup: RequestHandler = async (req, res) => {
    const input = registration.safeParse(req.body);
    if (!input.success)
      return res.status(400).json({ message: "Invalid registration details" });
    const { email, password, name } = input.data;
    const salt = randomBytes(16).toString("hex");
    const hash =
      "scrypt-v1:" +
      salt +
      ":" +
      (await derive(password, salt)).toString("hex");
    const id = randomUUID(),
      sid = randomUUID(),
      refreshToken = randomBytes(32).toString("base64url");
    // A duplicate email must create neither a user nor a session.
    const result = await db.query(
      `WITH registered AS (
 INSERT INTO users (id,email,name,"passwordHash","updatedAt","lastLoginAt")
 VALUES ($1,$2,$3,$4,now(),now()) ON CONFLICT (email) DO NOTHING RETURNING id)
 INSERT INTO sessions (id,"userId","refreshToken","expiresAt")
 SELECT $5,id,$6,now()+interval '30 days' FROM registered`,
      [id, email, name, hash, sid, digest(refreshToken)],
    );
    if (!result.rowCount)
      return res.status(409).json({ message: "Email already registered" });
    res.status(201).json({ token: await sign(id, sid), refreshToken });
  };
  const signin: RequestHandler = async (req, res) => {
    const input = credentials.safeParse(req.body);
    if (!input.success)
      return res.status(400).json({ message: "Invalid credentials" });
    const { email, password } = input.data;
    const {
      rows: [user],
    } = await db.query('SELECT id,"passwordHash" FROM users WHERE email=$1', [
      email,
    ]);
    const [version, salt, hash] = user?.passwordHash?.split(":") ?? [];
    // Run the same expensive operation even for unknown accounts.
    const candidate = await derive(password, salt ?? "missing");
    if (
      version !== "scrypt-v1" ||
      !/^[a-f0-9]{128}$/.test(hash) ||
      !timingSafeEqual(candidate, Buffer.from(hash, "hex"))
    )
      return res.status(401).json({ message: "Invalid credentials" });
    const sid = randomUUID(),
      refreshToken = randomBytes(32).toString("base64url");
    const result = await db.query(
      `WITH logged_in AS (
 UPDATE users SET "lastLoginAt"=now(),"updatedAt"=now()
 WHERE id=$1 AND status='ACTIVE' AND "deletedAt" IS NULL AND "passwordHash"=$2 RETURNING id)
 INSERT INTO sessions (id,"userId","refreshToken","expiresAt")
 SELECT $3,id,$4,now()+interval '30 days' FROM logged_in`,
      [user.id, user.passwordHash, sid, digest(refreshToken)],
    );
    if (!result.rowCount)
      return res.status(401).json({ message: "Invalid credentials" });
    res.json({ token: await sign(user.id, sid), refreshToken });
  };
  const refresh: RequestHandler = async (req, res) => {
    const input = sessionInput.safeParse(req.body);
    if (!input.success)
      return res.status(400).json({ message: "Invalid refresh token" });
    const refreshToken = randomBytes(32).toString("base64url");
    const {
      rows: [session],
    } = await db.query(
      `UPDATE sessions s SET "refreshToken"=$2 FROM users u
 WHERE s."refreshToken"=$1 AND s."expiresAt">now() AND u.id=s."userId"
 AND u.status='ACTIVE' AND u."deletedAt" IS NULL RETURNING s.id,s."userId"`,
      [digest(input.data.refreshToken), digest(refreshToken)],
    );
    if (!session)
      return res.status(401).json({ message: "Invalid refresh token" });
    res.json({ token: await sign(session.userId, session.id), refreshToken });
  };
  const logout: RequestHandler = async (req, res) => {
    const input = sessionInput.safeParse(req.body);
    if (!input.success)
      return res.status(400).json({ message: "Invalid refresh token" });
    await db.query('DELETE FROM sessions WHERE "refreshToken"=$1', [
      digest(input.data.refreshToken),
    ]);
    res.json({ message: "Logged out" });
  };
  const authenticate: RequestHandler = async (req, res, next) => {
    const token = req.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return res.status(401).json({ message: "Unauthorized" });
    const verified = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      requiredClaims: ["exp", "sub", "sid"],
    }).catch(() => null);
    const { sub, sid } = verified?.payload ?? {};
    if (!z.uuid().safeParse(sub).success || !z.uuid().safeParse(sid).success)
      return res.status(401).json({ message: "Unauthorized" });
    const {
      rows: [user],
    } = await db.query(
      `SELECT u.id,u.email,u.name,u.role FROM users u JOIN sessions s ON s."userId"=u.id
 WHERE u.id=$1 AND s.id=$2 AND s."expiresAt">now() AND u.status='ACTIVE' AND u."deletedAt" IS NULL`,
      [sub, sid],
    );
    if (!user) return res.status(401).json({ message: "Unauthorized" });
    res.locals.user = user;
    next();
  };
  const me: RequestHandler = (_req, res) => res.json({ user: res.locals.user });
  return { signup, signin, refresh, logout, authenticate, me };
}
