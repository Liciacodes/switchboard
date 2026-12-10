import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
 * The server actions, with Next.js's request APIs replaced by a small fake:
 * a cookie jar and request headers. Switchboard is mocked, so these tests can
 * see whether a key action would have reached it.
 */

const fake = vi.hoisted(() => ({
  cookies: new Map<string, { value: string; options?: Record<string, unknown> }>(),
  headers: new Map<string, string>(),
}));

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT ${url}`);
  }),
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (fake.cookies.has(name) ? { name, value: fake.cookies.get(name)!.value } : undefined),
    set: (name: string, value: string, options?: Record<string, unknown>) => void fake.cookies.set(name, { value, options }),
  }),
  headers: async () => ({ get: (name: string) => fake.headers.get(name.toLowerCase()) ?? null }),
}));
vi.mock("@/lib/switchboard", () => ({
  createKey: vi.fn(async ({ name }: { name: string }) => ({ key: "sb_new_key", record: { id: "k1", name } })),
  revokeKey: vi.fn(async () => ({})),
  SwitchboardError: class SwitchboardError extends Error {},
}));

const { createKeyAction, revokeKeyAction } = await import("@/app/keys/actions");
const { loginAction, logoutAction } = await import("@/app/login/actions");
const { createKey, revokeKey } = await import("@/lib/switchboard");
const { createSession, SESSION_COOKIE } = await import("@/lib/session");
const { LOGIN_LIMITS } = await import("@/lib/loginLimiter");

const PASSWORD = "correct horse battery";
const SECRET = "s".repeat(40);

const passwordForm = (password: string) => {
  const form = new FormData();
  form.set("password", password);
  return form;
};
const keyForm = () => {
  const form = new FormData();
  form.set("name", "my-app");
  return form;
};
// Each test logs in from its own IP, so the in-process failure counts don't mix.
let ipCounter = 0;
const newIp = () => `203.0.113.${++ipCounter}`;

beforeEach(() => {
  vi.stubEnv("DASHBOARD_PASSWORD", PASSWORD);
  vi.stubEnv("DASHBOARD_SESSION_SECRET", SECRET);
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  fake.cookies.clear();
  fake.headers.clear();
  fake.headers.set("x-real-ip", newIp());
  vi.mocked(createKey).mockClear();
  vi.mocked(revokeKey).mockClear();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("key actions refuse without a valid login", () => {
  it.each([
    ["no cookie", undefined],
    ["a forged cookie", `v1.${Date.now() + 60_000}.${"A".repeat(43)}`],
    ["a cookie signed with another secret", createSession({ password: PASSWORD, secret: "x".repeat(40) }).value],
  ])("with %s", async (_, cookie) => {
    if (cookie) fake.cookies.set(SESSION_COOKIE, { value: cookie });

    expect(await createKeyAction({ status: "idle" }, keyForm())).toEqual({ status: "error", message: "Log in to manage keys." });
    expect(await revokeKeyAction("k1")).toEqual({ error: "Log in to manage keys." });
    expect(createKey).not.toHaveBeenCalled();
    expect(revokeKey).not.toHaveBeenCalled();
  });

  it("when login isn't set up, even with a cookie that was valid before", async () => {
    fake.cookies.set(SESSION_COOKIE, { value: createSession({ password: PASSWORD, secret: SECRET }).value });
    vi.stubEnv("DASHBOARD_PASSWORD", "");

    expect((await createKeyAction({ status: "idle" }, keyForm())).status).toBe("error");
    expect((await revokeKeyAction("k1")).error).not.toBeNull();
    expect(createKey).not.toHaveBeenCalled();
    expect(revokeKey).not.toHaveBeenCalled();
  });
});

describe("loginAction", () => {
  it("sets an httpOnly, secure, SameSite=Lax session cookie for the right password, which the key actions accept", async () => {
    await expect(loginAction({ error: null }, passwordForm(PASSWORD))).rejects.toThrow("REDIRECT /keys");

    const cookie = fake.cookies.get(SESSION_COOKIE)!;
    expect(cookie.options).toMatchObject({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });

    expect((await createKeyAction({ status: "idle" }, keyForm())).status).toBe("created");
    expect(await revokeKeyAction("k1")).toEqual({ error: null });
    expect(createKey).toHaveBeenCalledOnce();
    expect(revokeKey).toHaveBeenCalledWith("k1");
  });

  it("refuses a wrong password and sets no cookie", async () => {
    expect(await loginAction({ error: null }, passwordForm("wrong password!"))).toEqual({ error: "Wrong password." });
    expect(fake.cookies.has(SESSION_COOKIE)).toBe(false);
  });

  it(`blocks an IP after ${LOGIN_LIMITS.perIp} wrong passwords, even for the right one`, async () => {
    for (let i = 0; i < LOGIN_LIMITS.perIp; i++) await loginAction({ error: null }, passwordForm(`guess ${i}`));

    expect(await loginAction({ error: null }, passwordForm(PASSWORD))).toEqual({ error: "Too many failed attempts. Try again later." });
    expect(fake.cookies.has(SESSION_COOKIE)).toBe(false);

    // A different IP can still log in.
    fake.headers.set("x-real-ip", newIp());
    await expect(loginAction({ error: null }, passwordForm(PASSWORD))).rejects.toThrow("REDIRECT /keys");
  });

  it("refuses every login when the rate limit store can't be reached", async () => {
    vi.stubEnv("UPSTASH_REDIS_REST_URL", "https://example.upstash.io");
    vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "token");
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));

    expect(await loginAction({ error: null }, passwordForm(PASSWORD))).toEqual({ error: "Login is unavailable right now. Try again later." });
    expect(fake.cookies.has(SESSION_COOKIE)).toBe(false);
  });

  it("refuses when login isn't set up", async () => {
    vi.stubEnv("DASHBOARD_SESSION_SECRET", "too short");
    expect(await loginAction({ error: null }, passwordForm(PASSWORD))).toEqual({ error: "Login isn't set up on this dashboard." });
  });
});

describe("logoutAction", () => {
  it("replaces the session cookie with an expired, empty one", async () => {
    fake.cookies.set(SESSION_COOKIE, { value: createSession({ password: PASSWORD, secret: SECRET }).value });
    await expect(logoutAction()).rejects.toThrow("REDIRECT /");

    const cookie = fake.cookies.get(SESSION_COOKIE)!;
    expect(cookie.value).toBe("");
    expect(cookie.options).toMatchObject({ maxAge: 0, httpOnly: true, secure: true, path: "/" });
    expect((await revokeKeyAction("k1")).error).not.toBeNull();
  });
});
