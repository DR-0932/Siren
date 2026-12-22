import {
  createHash,
  randomBytes,
  randomUUID,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { SignJWT, jwtVerify } from "jose";
import { Prisma, type PrismaClient } from "@repo/db";
import {
  validateAccessTokenClaims,
  validateSession,
  validateSignin,
  validateSignup,
} from "@repo/validation";

// Store only a digest so a database read cannot reveal usable refresh tokens.
function hashRefreshToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

// Keep the scrypt parameters in sync with the scrypt-v1 password format.
function derivePasswordKey(password: string, salt: string) {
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

const activeUser = { status: "ACTIVE", deletedAt: null } as const;

// Store the digest and enforce a fixed 30-day lifetime across refreshes.
function newSession(id: string, token: string) {
  return {
    id,
    refreshToken: hashRefreshToken(token),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  };
}

// Bind handlers to one database pool and signing key.
export function authControllers(db: PrismaClient, secret: string) {
  const key = Buffer.from(secret);
  if (key.length < 32) throw new Error("JWT_SECRET must be at least 32 bytes");

  // Bind each access token to a revocable session.
  async function signAccessToken(userId: string, sessionId: string) {
    return new SignJWT({ sid: sessionId })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(userId)
      .setJti(randomUUID())
      .setIssuedAt()
      .setExpirationTime("15m")
      .sign(key);
  }

  // Give a verified Google account one short-lived browser handoff.
  async function issueGoogleSession(id: string) {
    const token = randomBytes(32).toString("base64url");
    await db.user.update({
      where: { id, ...activeUser },
      data: {
        lastLoginAt: new Date(),
        sessions: { create: newSession(randomUUID(), token) },
      },
      select: { id: true },
    });
    return token;
  }

  // Create the account and its first session in one nested write.
  async function signup(req: Request, res: Response) {
    const input = validateSignup(req.body);
    if (!input.success) {
      return res.status(400).json({ message: "Invalid registration details" });
    }

    const { email, password, name } = input.data;
    const salt = randomBytes(16).toString("hex");
    const hash =
      "scrypt-v1:" +
      salt +
      ":" +
      (await derivePasswordKey(password, salt)).toString("hex");
    const id = randomUUID();
    const sid = randomUUID();
    const refreshToken = randomBytes(32).toString("base64url");

    try {
      await db.user.create({
        data: {
          id,
          email,
          name,
          passwordHash: hash,
          lastLoginAt: new Date(),
          sessions: { create: newSession(sid, refreshToken) },
        },
        select: { id: true },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        return res.status(409).json({ message: "Email already registered" });
      }
      throw error;
    }

    res
      .status(201)
      .json({ token: await signAccessToken(id, sid), refreshToken });
  }

  // Recheck the account and password at the moment the session is created.
  async function signin(req: Request, res: Response) {
    const input = validateSignin(req.body);
    if (!input.success) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const { email, password } = input.data;

    const user = await db.user.findUnique({
      where: { email },
      select: { id: true, passwordHash: true },
    });
    const [version, salt, hash] = user?.passwordHash?.split(":") ?? [];

    // Run the same expensive operation even for unknown accounts.
    const candidate = await derivePasswordKey(password, salt ?? "missing");
    if (
      !user?.passwordHash ||
      version !== "scrypt-v1" ||
      !/^[a-f0-9]{128}$/.test(hash) ||
      !timingSafeEqual(candidate, Buffer.from(hash, "hex"))
    ) {
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const sid = randomUUID();
    const refreshToken = randomBytes(32).toString("base64url");

    try {
      await db.user.update({
        where: { id: user.id, passwordHash: user.passwordHash, ...activeUser },
        data: {
          lastLoginAt: new Date(),
          sessions: { create: newSession(sid, refreshToken) },
        },
        select: { id: true },
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2025"
      ) {
        return res.status(401).json({ message: "Invalid credentials" });
      }
      throw error;
    }

    res.json({ token: await signAccessToken(user.id, sid), refreshToken });
  }

  // Replace the matching digest atomically so only one refresh can succeed.
  async function refresh(req: Request, res: Response) {
    const input = validateSession(req.body);
    if (!input.success) {
      return res.status(400).json({ message: "Invalid refresh token" });
    }

    const refreshToken = randomBytes(32).toString("base64url");

    const [session] = await db.session.updateManyAndReturn({
      where: {
        refreshToken: hashRefreshToken(input.data.refreshToken),
        expiresAt: { gt: new Date() },
        user: activeUser,
      },
      data: { refreshToken: hashRefreshToken(refreshToken) },
      select: { id: true, userId: true },
    });
    if (!session) {
      return res.status(401).json({ message: "Invalid refresh token" });
    }

    res.json({
      token: await signAccessToken(session.userId, session.id),
      refreshToken,
    });
  }

  // Revoke only the session identified by the supplied refresh token.
  async function logout(req: Request, res: Response) {
    const input = validateSession(req.body);
    if (!input.success) {
      return res.status(400).json({ message: "Invalid refresh token" });
    }

    await db.session.deleteMany({
      where: { refreshToken: hashRefreshToken(input.data.refreshToken) },
    });
    res.json({ message: "Logged out" });
  }

  // Check the signature and live session before exposing the public profile.
  async function authenticate(req: Request, res: Response, next: NextFunction) {
    const token = req.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return res.status(401).json({ message: "Unauthorized" });

    const verified = await jwtVerify(token, key, {
      algorithms: ["HS256"],
      requiredClaims: ["exp", "sub", "sid"],
    }).catch(() => null);
    const claims = validateAccessTokenClaims(verified?.payload);
    if (!claims.success) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const user = await db.user.findUnique({
      where: {
        id: claims.data.sub,
        ...activeUser,
        sessions: {
          some: { id: claims.data.sid, expiresAt: { gt: new Date() } },
        },
      },
      select: { id: true, email: true, name: true, role: true },
    });
    if (!user) return res.status(401).json({ message: "Unauthorized" });
    res.locals.user = user;
    next();
  }

  // Return the profile selected by the authentication middleware.
  async function me(_req: Request, res: Response) {
    res.json({ user: res.locals.user });
  }

  return {
    signup,
    signin,
    refresh,
    logout,
    authenticate,
    me,
    issueGoogleSession,
  };
}
