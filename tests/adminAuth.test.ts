import express, { type ErrorRequestHandler } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { toApiError } from "../src/lib/errors.js";
import { requireAdminToken } from "../src/middleware/adminAuth.js";

const TOKEN = "admin-token-for-tests-0123456789abcdef";

// A tiny app with just the admin check and one route behind it.
function makeApp(adminToken: string | undefined) {
  const app = express();
  app.get("/admin/ping", requireAdminToken(adminToken), (_req, res) => {
    res.json({ ok: true });
  });
  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    const apiError = toApiError(err);
    res.status(apiError.status).json(apiError.toBody());
  };
  app.use(onError);
  return app;
}

describe("requireAdminToken", () => {
  it("lets the right token through", async () => {
    const res = await request(makeApp(TOKEN)).get("/admin/ping").set("Authorization", `Bearer ${TOKEN}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true });
  });

  it.each([
    ["no header", undefined],
    ["a wrong token", "Bearer wrong-token"],
    ["the right token with one character changed", `Bearer ${TOKEN.slice(0, -1)}X`],
    ["the token without Bearer", TOKEN],
    ["an sb_ API key", "Bearer sb_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
  ])("rejects %s with 401", async (_label, header) => {
    const req = request(makeApp(TOKEN)).get("/admin/ping");
    const res = await (header === undefined ? req : req.set("Authorization", header));
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("invalid_admin_token");
  });

  it("refuses everything when ADMIN_TOKEN is not set, whatever is sent", async () => {
    const app = makeApp(undefined);
    for (const header of [undefined, "Bearer ", "Bearer undefined", `Bearer ${TOKEN}`]) {
      const req = request(app).get("/admin/ping");
      const res = await (header === undefined ? req : req.set("Authorization", header));
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe("admin_disabled");
    }
  });
});
