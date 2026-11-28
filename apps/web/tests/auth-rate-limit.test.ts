import { test } from "node:test";
import assert from "node:assert/strict";
import {
  clientIpFrom,
  rateLimitLogin,
  rateLimitPasswordReset,
} from "../src/lib/auth-rate-limit.ts";

test("clientIpFrom prefers the first X-Forwarded-For hop", () => {
  const h = new Headers({
    "x-forwarded-for": "203.0.113.5, 192.0.2.10",
    "x-real-ip": "192.0.2.10",
  });
  assert.equal(clientIpFrom(h), "203.0.113.5");
});

test("login rate limit trips after 10 attempts from one IP", () => {
  const ip = `test-ip-${Date.now()}`;
  let last = { ok: true, remaining: 0, retryAfterSec: 0 };
  for (let i = 0; i < 10; i++) {
    last = rateLimitLogin(ip, `user-${i}@example.com`);
    assert.equal(last.ok, true);
  }
  const blocked = rateLimitLogin(ip, "extra@example.com");
  assert.equal(blocked.ok, false);
  assert.ok(blocked.retryAfterSec >= 1);
});

test("login rate limit trips after 5 attempts for one email", () => {
  const email = `same-${Date.now()}@example.com`;
  for (let i = 0; i < 5; i++) {
    const r = rateLimitLogin(`ip-${i}-${Date.now()}`, email);
    assert.equal(r.ok, true);
  }
  const blocked = rateLimitLogin(`ip-final-${Date.now()}`, email);
  assert.equal(blocked.ok, false);
});

test("password reset rate limit trips after 5 attempts per IP", () => {
  const ip = `reset-ip-${Date.now()}`;
  for (let i = 0; i < 5; i++) {
    assert.equal(rateLimitPasswordReset(ip).ok, true);
  }
  assert.equal(rateLimitPasswordReset(ip).ok, false);
});
