import express, { type ErrorRequestHandler } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { generateApiKey } from "../src/lib/apiKeys.js";
import { toApiError } from "../src/lib/errors.js";
import { requireApiKey } from "../src/middleware/auth.js";
import { MemoryKeyStore } from "../src/stores/keyStore.js";

// A tiny app with just the auth check and one route that echoes the key id.
function makeApp(store: MemoryKeyStore) {
  const app = express();
  app.get("/whoami", requireApiKey(store), (_req, res) => {
    res.json({ id: res.locals.apiKey.id, name: res.locals.apiKey.name });
  });
  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    const apiError = toApiError(err);
    res.status(apiError.status).json(apiError.toBody());
  };
  app.use(onError);
  return app;
}

describe("requireApiKey", () => {
  let store: MemoryKeyStore;
  let app: ReturnType<typeof makeApp>;
  let key: string;
  let keyId: string;

  beforeEach(async () => {
    store = new MemoryKeyStore();
    app = makeApp(store);
    const generated = generateApiKey();
    key = generated.key;
    keyId = (await store.create({ name: "test-app", prefix: generated.prefix, hash: generated.hash })).id;
  });

  it("lets a valid key through and exposes it to the route", async () => {
    const res = await request(app).get("/whoami").set("Authorization", `Bearer ${key}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: keyId, name: "test-app" });
  });

  it("records when the key was last used", async () => {
    await request(app).get("/whoami").set("Authorization", `Bearer ${key}`);
    const [listed] = await store.list();
    expect(listed?.lastUsedAt).toBeInstanceOf(Date);
  });

  it("rejects a missing header with an OpenAI-style 401", async () => {
    const res = await request(app).get("/whoami");
    expect(res.status).toBe(401);
    expect(res.body.error).toMatchObject({ type: "invalid_request_error", code: "invalid_api_key" });
    expect(res.body.error.message).toMatch(/Authorization: Bearer/);
  });

  it("rejects a header without Bearer", async () => {
    const res = await request(app).get("/whoami").set("Authorization", key);
    expect(res.status).toBe(401);
  });

  it("rejects a well-formed key that does not exist", async () => {
    const res = await request(app).get("/whoami").set("Authorization", `Bearer ${generateApiKey().key}`);
    expect(res.status).toBe(401);
  });

  it("rejects junk without looking it up", async () => {
    const res = await request(app).get("/whoami").set("Authorization", "Bearer not-a-key");
    expect(res.status).toBe(401);
  });

  it("rejects a revoked key", async () => {
    await store.revoke(keyId);
    const res = await request(app).get("/whoami").set("Authorization", `Bearer ${key}`);
    expect(res.status).toBe(401);
    expect(res.body.error.message).toMatch(/revoked/);
  });
});
