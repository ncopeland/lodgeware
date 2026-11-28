import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
});
