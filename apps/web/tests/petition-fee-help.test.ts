import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { petitionFeeCents } from "../src/lib/payments/config";
import {
  applyFeeHelp,
  resolvePetitionConfig,
} from "../src/lib/petition";

function feeHelpOf(form: { sections: { fields: { name: string; help?: string }[] }[] }): string | undefined {
  for (const section of form.sections) {
    for (const field of section.fields) {
      if (field.name === "fee_enclosed") return field.help;
    }
  }
  return undefined;
}

describe("petition fee help", () => {
  it("does not name a specific lodge in the default form", () => {
    const help = feeHelpOf(resolvePetitionConfig().form) ?? "";
    assert.match(help, /contact the lodge secretary/i);
    assert.doesNotMatch(help, /\$50/);
  });

  it("applies a lodge petitionFeeHelp to the fee_enclosed field", () => {
    const custom = "The Example Lodge initiation fee for the three degrees is $100.";
    const form = applyFeeHelp(resolvePetitionConfig().form, custom);
    assert.equal(feeHelpOf(form), custom);
  });

  it("treats a blank or zero fee as no charge and keeps positive amounts", () => {
    assert.deepEqual(petitionFeeCents(""), { ok: true, cents: 0 });
    assert.deepEqual(petitionFeeCents("0"), { ok: true, cents: 0 });
    assert.deepEqual(petitionFeeCents("$0.00"), { ok: true, cents: 0 });
    assert.deepEqual(petitionFeeCents("150"), { ok: true, cents: 15000 });
    assert.deepEqual(petitionFeeCents("150.50"), { ok: true, cents: 15050 });
    assert.deepEqual(petitionFeeCents("free"), { ok: false });
    assert.deepEqual(petitionFeeCents("-5"), { ok: false });
  });
});
