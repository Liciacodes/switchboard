/**
 * Errors that Switchboard sends back to callers, shaped like OpenAI's errors:
 *
 *   { "error": { "message": "...", "type": "...", "param": null, "code": "..." } }
 *
 * OpenAI client libraries read this shape and show a proper error message.
 * Anywhere in the app can `throw` one of these; one error handler (step 7)
 * turns it into the HTTP response.
 */

export interface OpenAIErrorBody {
  error: {
    message: string;
    type: string;
    param: string | null;
    code: string | null;
  };
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly type: string,
    readonly code: string | null = null,
    readonly param: string | null = null,
    /** Extra response headers, e.g. Retry-After on a 429. */
    readonly headers: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }

  toBody(): OpenAIErrorBody {
    return { error: { message: this.message, type: this.type, param: this.param, code: this.code } };
  }
}

// Helpers for the errors we use, so status codes and types stay consistent.

export const badRequest = (message: string, param: string | null = null, code: string | null = null) =>
  new ApiError(400, message, "invalid_request_error", code, param);

export const unauthorized = (message = "Invalid or missing API key.") =>
  new ApiError(401, message, "invalid_request_error", "invalid_api_key");

export const adminUnauthorized = () =>
  new ApiError(401, "Invalid or missing admin token.", "invalid_request_error", "invalid_admin_token");

/** ADMIN_TOKEN is not set, so the admin API is turned off. */
export const adminDisabled = () =>
  new ApiError(403, "The admin API is turned off. Set ADMIN_TOKEN to turn it on.", "invalid_request_error", "admin_disabled");

export const notFound =(message = "Not found.") => new ApiError(404, message, "invalid_request_error", "not_found");

export const rateLimited = (message: string, retryAfterSeconds: number) =>
  new ApiError(429, message, "rate_limit_error", "rate_limit_exceeded", null, {
    "Retry-After": String(retryAfterSeconds),
  });

/** The model name is neither an alias nor a "provider/model" pin we can serve. Same code OpenAI uses. */
export const modelNotFound = (message: string) =>
  new ApiError(404, message, "invalid_request_error", "model_not_found", "model");

/** A provider said the request itself is invalid (400 or 422). Passed on to the caller, no fallback. */
export const providerRejected = (status: number, message: string) =>
  new ApiError(status, message, "invalid_request_error", "provider_rejected_request");

/** The alias exists, but no provider serving it has an API key configured. */
export const noProviderAvailable = (message: string) =>
  new ApiError(503, message, "server_error", "no_provider_available");

/** Every provider failed. 502 = "the servers behind me failed". */
export const allProvidersFailed = (message: string) =>
  new ApiError(502, message, "server_error", "all_providers_failed");

export const internalError = () =>
  new ApiError(500, "Internal server error.", "server_error", "internal_error");

/** Turns anything thrown into an ApiError. Unknown errors become a 500 with no internal details leaked. */
export function toApiError(err: unknown): ApiError {
  return err instanceof ApiError ? err : internalError();
}
