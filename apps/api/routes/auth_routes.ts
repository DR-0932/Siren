import { googleRoutes, takeHandoff } from "./google.ts";
import {
  Router,
  type Request,
  type Response,
  type NextFunction,
} from "express";
import { rateLimit } from "express-rate-limit";
import type { PrismaClient } from "@repo/db";
import { authControllers } from "../controllers/auth_controllers.ts";

// Prevent clients and proxies from caching tokens or profiles.
function disableCaching(_req: Request, res: Response, next: NextFunction) {
  res.set("Cache-Control", "no-store");
  next();
}

// Share the attempt limit across both password endpoints.
export function authRoutes(db: PrismaClient, secret: string) {
  const router = Router();
  const auth = authControllers(db, secret);
  const limit = rateLimit({
    windowMs: 15 * 60_000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many attempts" },
  });

  router.use(disableCaching);

  router.use(googleRoutes(db, secret, auth.issueGoogleSession));

  // Keep account credentials out of redirect URLs and browser history.
  router.post("/google/session", limit, async function redeem(req, res) {
    req.body = { refreshToken: takeHandoff(req, res) };
    return auth.refresh(req, res);
  });
  router.post("/signup", limit, auth.signup);
  router.post("/signin", limit, auth.signin);
  router.post("/refresh", auth.refresh);
  router.post("/logout", auth.logout);
  router.get("/me", auth.authenticate, auth.me);

  return router;
}
