import { test } from "node:test";
import assert from "node:assert/strict";
import { proposeBillingNames } from "./capture-lines.ts";

test("proposes a billing name only on a single exact match", () => {
  const cases = [
    { id: "hoag", name: "HOI v. Hoag", client: null },
    { id: "rs", name: "Ryan Seacrest", client: "Ryan Seacrest" },
    { id: "tia", name: "Cedars - Tia", client: "Cedars" },
    { id: "ab218", name: "COLA - AB 218", client: "COLA" },
  ];
  const clients = ["HOI/Hoag", "RS/General", "Cedars/Tia", "COLA/Does", "GW/Business Dev."];
  const p = proposeBillingNames(cases, clients, [{ typed: "COLA/AB 218", canonical: "COLA/Does" }]);
  assert.deepEqual(
    p.map((x) => x.proposal),
    ["HOI/Hoag", "RS/General", "Cedars/Tia", "COLA/Does"]
  );
  assert.equal(proposeBillingNames([{ id: "x", name: "Nothing Like It", client: null }], clients)[0].proposal, null);
});
