import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import type { Pool } from "pg";
import { authControllers } from "../controllers/auth_controllers.ts";

export function authRoutes(db: Pool, secret: string) {
  const router = Router();
  const auth = authControllers(db, secret);
  const limit = rateLimit({
    windowMs: 15 * 60_000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many attempts" },
  });
  router.use((_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.post("/signup", limit, auth.signup);
  router.post("/signin", limit, auth.signin);
  router.post("/refresh", auth.refresh);
  router.post("/logout", auth.logout);
  router.get("/me", auth.authenticate, auth.me);
  return router;
}
