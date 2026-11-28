import { test } from "node:test";
import assert from "node:assert/strict";
import { isDecisionText, logDisplay } from "./case-log.ts";

test("decisions are marked by decided: or decision:", () => {
  assert.ok(isDecisionText("HOI/Hoag decided: no opposition to continuance"));
  assert.ok(isDecisionText("Tia - decision: settle at mediation"));
  assert.ok(isDecisionText("Decided: hold off on the motion"));
  assert.ok(!isDecisionText("OC undecided about the stipulation"));
  assert.ok(!isDecisionText("HOI/Hoag - OC says they'll stipulate"));
});

test("display drops the matter and the marker, keeps the words", () => {
  assert.equal(logDisplay("HOI/Hoag decided: no opposition to continuance"), "No opposition to continuance");
  assert.equal(logDisplay("HOI/Hoag - OC says they'll stipulate"), "OC says they'll stipulate");
  assert.equal(logDisplay("Tia - call went well, client wants to settle"), "Call went well, client wants to settle");
  assert.equal(logDisplay("Expert report came in late"), "Expert report came in late");
});
