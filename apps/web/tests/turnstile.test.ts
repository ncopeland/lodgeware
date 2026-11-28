import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { turnstileEnabled, verifyTurnstile } from "../src/lib/turnstile";

const KEYS = ["TURNSTILE_SECRET", "TURNSTILE_SITE_KEY", "NEXT_PUBLIC_TURNSTILE_SITE_KEY", "NODE_ENV"] as const;
const saved: Record<string, string | undefined> = {};
for (const k of KEYS) saved[k] = process.env[k];

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("optional Turnstile", () => {
  it("is disabled and allows requests when no secret is set, including production", async () => {
    delete process.env.TURNSTILE_SECRET;
    process.env.NODE_ENV = "production";
    assert.equal(turnstileEnabled(), false);
    const result = await verifyTurnstile(null, "192.0.2.10");
    assert.deepEqual(result, { ok: true });
  });
});
