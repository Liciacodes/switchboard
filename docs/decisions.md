# Design decisions

The main choices behind Switchboard, and why each was made.

1. **Fall back on most errors.** A request moves to the next provider (Groq, then Gemini, then OpenRouter) after a timeout, a network error, a bad reply, or 401/403/404/429/5xx. Each of those is a problem with that provider, and another one can usually still answer.

2. **Stop on 400 and 422.** These mean the request itself is wrong, so another provider would most likely refuse it too. Passing the error straight back is faster and shows the caller what to fix. The known cost: if only one provider rejects a parameter, the request fails without trying the others.

3. **Log 401/403/404 as errors that name the provider.** Fallback hides these from the caller, so they would go unnoticed. They usually mean a bad provider key or a wrong model name, which someone needs to fix.

4. **Pinned models never fall back.** A model like `groq/openai/gpt-oss-120b` asks for one provider on purpose, so the caller gets that provider's answer or its error, never a different model.

5. **Fail open when Redis is down.** The cache counts a failed read as a miss, and the rate limiter lets the request through. Both log an error each time. Redis is there to save time and enforce fair use; losing it should not take the whole gateway offline.

6. **Store only a hash of each API key.** Keys are 256 random bits, saved as a SHA-256 hash plus a 12-character prefix for telling them apart. A database leak then gives no usable keys, and the full key is shown only once, when it is created. A fast hash is enough because the keys are random, not passwords.

7. **Fixed-window rate limits.** One counter per key per clock minute and one per UTC day, each expiring on its own. It takes two increments per request, is easy to reason about, and gives exact reset times for the `X-RateLimit-*` and `Retry-After` headers. The cost is that a burst at a window boundary can briefly allow up to twice the per-minute limit.

8. **Refunded rejections.** A blocked request is taken back off both counters, so an app that keeps retrying while blocked does not use up its daily allowance.

9. **Cache key = API key id + the whole request.** It is a SHA-256 of the key id and the request with its object keys sorted (only `stream` is left out). One app never gets another app's answer, any change to a parameter is a new entry, and field order does not matter. `Cache-Control: no-cache` skips the lookup when a fresh answer is needed.

10. **One admin token, closed by default.** The `/admin` endpoints need `ADMIN_TOKEN` as a Bearer token, and refuse every request (403) when it is not set. Both tokens are hashed before a timing-safe comparison, so response time reveals nothing. The dashboard sends the token from its server only, so it never reaches the browser. It is a single shared secret, which suits a self-hosted gateway with one operator.
