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
  const clients = ["HOI/Hoag", "RS/General", "Cedars/Tia", "COLA/Does", "GW/Business Dev."].map((name) => ({
    name,
    active: true,
    aliases: [] as string[],
  }));
  const p = proposeBillingNames(cases, clients, [{ typed: "COLA/AB 218", canonical: "COLA/Does" }]);
  assert.deepEqual(
    p.map((x) => x.proposal),
    ["HOI/Hoag", "RS/General", "Cedars/Tia", "COLA/Does"]
  );
  assert.equal(proposeBillingNames([{ id: "x", name: "Nothing Like It", client: null }], clients)[0].proposal, null);
});

test("inactive rows, periods, spaces and the Clients tab's own aliases", () => {
  const cases = [
    { id: "bb", name: "COLA - B.B.", client: "COLA" },
    { id: "ks", name: "COLA - Klein/Sonenberg", client: "COLA" },
    { id: "howard", name: "COLA - Howard", client: "COLA" },
    { id: "fc4", name: "COLA - Fight Club 4", client: "COLA" },
    { id: "adams", name: "COLA - Adams", client: "COLA" },
    { id: "fire", name: "Fire Cases", client: null },
  ];
  const clients = [
    { name: "COLA/BB", active: true, aliases: [] },
    { name: "COLA/Klein Sonenberg", active: false, aliases: [] },
    { name: "COLA/Kenji Howard", active: true, aliases: ["COLA - Kenji Howard", "COLA/Howard"] },
    { name: "COLA/Fight Club 4 (Ramos)", active: true, aliases: ["COLA/Fight Club 4", "Fight club 4"] },
    { name: "COLA/Adams", active: false, aliases: [] },
    { name: "Fire cases", active: true, aliases: ["Fire Cases", "GW Fire"] },
  ];
  assert.deepEqual(
    proposeBillingNames(cases, clients).map((p) => p.proposal),
    ["COLA/BB", "COLA/Klein Sonenberg", "COLA/Kenji Howard", "COLA/Fight Club 4 (Ramos)", "COLA/Adams", "Fire cases"]
  );
});