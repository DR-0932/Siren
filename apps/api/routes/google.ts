import { Router, type Request, type Response } from "express";
import { createHash, randomBytes } from "node:crypto";
import { createRemoteJWKSet, jwtVerify, SignJWT } from "jose";
import { validateGoogleIdentity } from "@repo/validation";
import { Prisma, type PrismaClient } from "@repo/db";

const keys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);

// Use isolated cookie names for the provider round-trip and one-time session handoff.
function cookie(req: Request, name: string) {
  return req
    .get("cookie")
    ?.split(/;\s*/)
    .find((pair) => pair.startsWith(name + "="))
    ?.slice(name.length + 1);
}

// Keep the code verifier and nonce in a short-lived signed browser cookie.
export function googleRoutes(
  db: PrismaClient,
  secret: string,
  issue: (id: string) => Promise<string>,
) {
  const router = Router();
  const {
    GOOGLE_CLIENT_ID: clientId,
    GOOGLE_CLIENT_SECRET: clientSecret,
    PUBLIC_ORIGIN: origin,
  } = process.env;
  const enabled = Boolean(clientId && clientSecret && origin);
  router.get("/providers", (_req, res) => res.json({ google: enabled }));
  if (!enabled) return router;
  const redirectUri = new URL("/api/auth/google/callback", origin).href;
  const options = {
    httpOnly: true,
    secure: redirectUri.startsWith("https:"),
    sameSite: "lax" as const,
    path: "/api/auth/google",
  };
  const key = Buffer.from(secret);

  // Bind this authorization request to the initiating browser.
  async function start(_req: Request, res: Response) {
    const state = randomBytes(32).toString("hex");
    const nonce = randomBytes(32).toString("hex");
    const verifier = randomBytes(48).toString("base64url");
    const flow = await new SignJWT({ state, nonce, verifier })
      .setProtectedHeader({ alg: "HS256" })
      .setAudience("google-flow")
      .setExpirationTime("10m")
      .sign(key);
    res.cookie("googleFlow", flow, { ...options, maxAge: 600000 });
    const params = new URLSearchParams({
      client_id: clientId!,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      nonce,
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    });
    res.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params);
  }

  // Never silently attach a provider to an existing password account by email.
  async function callback(req: Request, res: Response) {
    res.clearCookie("googleFlow", options);
    const flow = await jwtVerify(cookie(req, "googleFlow") ?? "", key, {
      audience: "google-flow",
      algorithms: ["HS256"],
    }).catch(() => null);
    if (
      !flow ||
      req.query.state !== flow.payload.state ||
      typeof req.query.code !== "string"
    )
      return res.status(400).send("Restart Google sign-in.");
    try {
      const exchange = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        body: new URLSearchParams({
          client_id: clientId!,
          client_secret: clientSecret!,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
          code: req.query.code,
          code_verifier: String(flow.payload.verifier),
        }),
        signal: AbortSignal.timeout(10000),
      });
      if (!exchange.ok) return res.sendStatus(401);
      const { id_token } = await exchange.json();
      const verified = await jwtVerify(id_token, keys, {
        issuer: ["https://accounts.google.com", "accounts.google.com"],
        audience: clientId!,
        algorithms: ["RS256"],
        requiredClaims: ["exp", "iat", "nonce"],
      });
      const identity = validateGoogleIdentity(verified.payload);
      if (!identity.success || verified.payload.nonce !== flow.payload.nonce)
        return res.sendStatus(401);
      const { sub, email, name } = identity.data;
      const account = { provider: "google", providerAccountId: sub };
      const existing = await db.account.findUnique({
        where: { provider_providerAccountId: account },
        select: { userId: true },
      });
      const userId =
        existing?.userId ??
        (
          await db.user.create({
            data: {
              email,
              name,
              emailVerified: new Date(),
              accounts: { create: account },
            },
            select: { id: true },
          })
        ).id;
      const handoff = await issue(userId);
      res.cookie("googleHandoff", handoff, { ...options, maxAge: 60000 });
      res.redirect("/?signin=google");
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      )
        return res
          .status(409)
          .send(
            "This email already has an account. Sign in with your password.",
          );
      return res
        .status(401)
        .send("Google sign-in failed. Return to the builder to retry.");
    }
  }
  router.get("/google", start);
  router.get("/google/callback", callback);
  return router;
}

// Reuse refresh rotation so a captured handoff cannot be redeemed twice.
export function takeHandoff(req: Request, res: Response) {
  const token = cookie(req, "googleHandoff");
  res.clearCookie("googleHandoff", { path: "/api/auth/google" });
  return token;
}
