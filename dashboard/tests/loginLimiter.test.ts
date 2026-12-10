import { describe, expect, it, vi } from "vitest";
import { clientIp, LOGIN_LIMITS, loginLimiter, memoryLoginLimiter, upstashLoginLimiter } from "@/lib/loginLimiter";

describe("memoryLoginLimiter", () => {
  it(`blocks an IP after ${LOGIN_LIMITS.perIp} failures, and not other IPs`, async () => {
    const limiter = memoryLoginLimiter(() => 0);
    for (let i = 0; i < LOGIN_LIMITS.perIp - 1; i++) await limiter.recordFailure("1.1.1.1");
    expect(await limiter.isBlocked("1.1.1.1")).toBe(false);
    await limiter.recordFailure("1.1.1.1");
    expect(await limiter.isBlocked("1.1.1.1")).toBe(true);
    expect(await limiter.isBlocked("2.2.2.2")).toBe(false);
  });

  it("unblocks when the window ends", async () => {
    let now = 0;
    const limiter = memoryLoginLimiter(() => now);
    for (let i = 0; i < LOGIN_LIMITS.perIp; i++) await limiter.recordFailure("1.1.1.1");
    now = LOGIN_LIMITS.ipWindowSeconds * 1000 - 1;
    expect(await limiter.isBlocked("1.1.1.1")).toBe(true);
    now = LOGIN_LIMITS.ipWindowSeconds * 1000;
    expect(await limiter.isBlocked("1.1.1.1")).toBe(false);
  });

  it(`blocks everyone after ${LOGIN_LIMITS.global} failures from many IPs`, async () => {
    const limiter = memoryLoginLimiter(() => 0);
    for (let i = 0; i < LOGIN_LIMITS.global; i++) await limiter.recordFailure(`10.0.0.${i}`);
    expect(await limiter.isBlocked("9.9.9.9")).toBe(true);
  });
});

describe("upstashLoginLimiter", () => {
  const answer = (results: unknown[]) => new Response(JSON.stringify(results.map((result) => ({ result }))), { status: 200 });

  it("reads both counts in one pipeline call, with the token", async () => {
    const fetchFn = vi.fn(async () => answer(["2", null]));
    const limiter = upstashLoginLimiter("https://example.upstash.io/", "tok", fetchFn);
    expect(await limiter.isBlocked("1.1.1.1")).toBe(false);

    expect(fetchFn).toHaveBeenCalledOnce();
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://example.upstash.io/pipeline");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer tok");
    expect(JSON.parse(init.body as string)).toEqual([
      ["GET", "sb:login-fail:ip:1.1.1.1"],
      ["GET", "sb:login-fail:all"],
    ]);
  });

  it("is blocked by either count", async () => {
    expect(await upstashLoginLimiter("https://u", "t", async () => answer([String(LOGIN_LIMITS.perIp), "0"])).isBlocked("ip")).toBe(true);
    expect(await upstashLoginLimiter("https://u", "t", async () => answer([null, String(LOGIN_LIMITS.global)])).isBlocked("ip")).toBe(true);
  });

  it("counts a failure and starts each window only once", async () => {
    const fetchFn = vi.fn(async () => answer([1, 1, 1, 1]));
    await upstashLoginLimiter("https://u", "t", fetchFn).recordFailure("1.1.1.1");
    const [, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual([
      ["INCR", "sb:login-fail:ip:1.1.1.1"],
      ["EXPIRE", "sb:login-fail:ip:1.1.1.1", LOGIN_LIMITS.ipWindowSeconds, "NX"],
      ["INCR", "sb:login-fail:all"],
      ["EXPIRE", "sb:login-fail:all", LOGIN_LIMITS.globalWindowSeconds, "NX"],
    ]);
  });

  it("throws (so login is refused) when Upstash fails", async () => {
    await expect(upstashLoginLimiter("https://u", "t", async () => new Response("no", { status: 401 })).isBlocked("ip")).rejects.toThrow("401");
    await expect(
      upstashLoginLimiter("https://u", "t", async () => new Response(JSON.stringify([{ error: "WRONGTYPE" }, { result: null }]))).isBlocked("ip"),
    ).rejects.toThrow("WRONGTYPE");
    await expect(
      upstashLoginLimiter("https://u", "t", async () => {
        throw new TypeError("fetch failed");
      }).isBlocked("ip"),
    ).rejects.toThrow("fetch failed");
  });
});

describe("loginLimiter", () => {
  it("uses Upstash only when both settings are present", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify([{ result: null }, { result: null }])));
    await loginLimiter({ UPSTASH_REDIS_REST_URL: "https://u", UPSTASH_REDIS_REST_TOKEN: "t" }).isBlocked("ip");
    expect(fetchSpy).toHaveBeenCalledOnce();

    await loginLimiter({ UPSTASH_REDIS_REST_URL: "https://u", UPSTASH_REDIS_REST_TOKEN: "" }).isBlocked("ip");
    await loginLimiter({}).isBlocked("ip");
    expect(fetchSpy).toHaveBeenCalledOnce();
    fetchSpy.mockRestore();
  });
});

describe("clientIp", () => {
  const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });

  it("prefers x-real-ip, then the first x-forwarded-for entry", () => {
    expect(clientIp(headers({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }))).toBe("1.1.1.1");
    expect(clientIp(headers({ "x-forwarded-for": " 2.2.2.2 , 3.3.3.3" }))).toBe("2.2.2.2");
    expect(clientIp(headers({}))).toBe("unknown");
  });
});
