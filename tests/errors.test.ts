import { describe, expect, it } from "vitest";
import { ApiError, badRequest, rateLimited, toApiError } from "../src/lib/errors.js";

describe("ApiError", () => {
  it("renders the OpenAI error shape", () => {
    expect(badRequest("messages is required", "messages").toBody()).toEqual({
      error: { message: "messages is required", type: "invalid_request_error", param: "messages", code: null },
    });
  });

  it("puts Retry-After on rate limit errors", () => {
    const err = rateLimited("Too many requests", 12);
    expect(err.status).toBe(429);
    expect(err.headers).toEqual({ "Retry-After": "12" });
  });

  it("hides unknown errors behind a generic 500", () => {
    const err = toApiError(new Error("db password is hunter2"));
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(500);
    expect(err.message).not.toContain("hunter2");
  });
});
