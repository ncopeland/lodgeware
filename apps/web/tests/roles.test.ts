import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canEditPublicSite,
  canManageDues,
  canUseLedger,
  isOfficer,
} from "../src/lib/roles.ts";

test("isOfficer allows officers and line chairs, not members", () => {
  assert.equal(isOfficer("member"), false);
  assert.equal(isOfficer(null), false);
  assert.equal(isOfficer("admin"), true);
  assert.equal(isOfficer("officer"), true);
  assert.equal(isOfficer("secretary"), true);
  assert.equal(isOfficer("wm"), true);
});

test("canEditPublicSite follows isOfficer", () => {
  assert.equal(canEditPublicSite("member"), false);
  assert.equal(canEditPublicSite("officer"), true);
});

test("canUseLedger is officers including the treasurer, not members", () => {
  assert.equal(canUseLedger("member"), false);
  assert.equal(canUseLedger("treasurer"), true);
  assert.equal(canUseLedger("officer"), true);
});

test("canManageDues is treasurer/secretary/wm/admin only", () => {
  assert.equal(canManageDues("member"), false);
  assert.equal(canManageDues("officer"), false);
  assert.equal(canManageDues("treasurer"), true);
  assert.equal(canManageDues("secretary"), true);
  assert.equal(canManageDues("admin"), true);
});
