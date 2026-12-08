import { timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import { adminDisabled, adminUnauthorized } from "../lib/errors.js";
import { sha256Hex } from "../lib/stableHash.js";

/**
 * Guards the /admin endpoints.
 *
 *   Authorization: Bearer <ADMIN_TOKEN>
 *
 * With no ADMIN_TOKEN configured, every admin request is refused (403).
 * Both tokens are hashed before comparing, so they are always the same length
 * and timingSafeEqual takes the same time however much of the token is right.
 */
export function requireAdminToken(adminToken: string | undefined): RequestHandler {
  const expected = adminToken ? Buffer.from(sha256Hex(adminToken), "hex") : null;

  return (req, _res, next) => {
    if (!expected) throw adminDisabled();

    const given = req.get("authorization")?.match(/^Bearer\s+(\S+)\s*$/i)?.[1];
    if (!given || !timingSafeEqual(Buffer.from(sha256Hex(given), "hex"), expected)) throw adminUnauthorized();

    next();
  };
}
