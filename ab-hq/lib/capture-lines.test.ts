import { test } from "node:test";
import assert from "node:assert/strict";
import { splitCaptureLines, leadingTime, matchMatter } from "./capture-lines.ts";

const TODAY = "2026-11-18"; // a Wednesday
const MATTERS = [
  { id: "hoag", name: "HOI v. Hoag", client: null },
  { id: "rs", name: "Ryan Seacrest", client: "Ryan Seacrest" },
  { id: "falero", name: "RS - Falero", client: "RS" },
  { id: "tia", name: "Cedars - Tia", client: "Cedars" },
  { id: "cullors", name: "COLA - Cullors", client: "COLA" },
];

test("Andy's input: three events today at 14:30, 15:00 and 16:30", () => {
  const raw =
    "Please put on calendar today:\n2:30 pm - COLA/Hernandez meeting with Team re next steps\n3 pm - HOI/Hoag meet with Clients re Hoag proposal\n4:30 - RS / Gen - Amazon Meeting";
  const items = splitCaptureLines(raw, TODAY, MATTERS)!;
  assert.equal(items.length, 3);
  assert.deepEqual(items.map((i) => i.date), [TODAY, TODAY, TODAY]);
  assert.deepEqual(items.map((i) => i.time), ["14:30", "15:00", "16:30"]);
  assert.ok(items.every((i) => i.calendar));
  assert.deepEqual(items.map((i) => i.matterId), [null, "hoag", "rs"]);
  assert.equal(items[0].matterProblem, 'No case matches "COLA/Hernandez"');
  assert.deepEqual(items.map((i) => i.title), [
    "Meeting with Team re next steps",
    "Meet with Clients re Hoag proposal",
    "Amazon Meeting",
  ]);
});

test("a later header changes the date for the lines below it", () => {
  const items = splitCaptureLines("Today:\n10am - Tia call\nTomorrow:\n9:30 am - HOI/Hoag prep", TODAY, MATTERS)!;
  assert.deepEqual(items.map((i) => [i.date, i.time]), [[TODAY, "10:00"], ["2026-11-19", "09:30"]]);
  assert.ok(!items[0].calendar);
});

test("a line's own date wins over the header", () => {
  const items = splitCaptureLines("Please calendar:\n11/20 2 pm - HOI/Hoag hearing\n3 pm - RS/General call", TODAY, MATTERS)!;
  assert.equal(items[1].date, null); // header had no date
  assert.equal(items.length, 2);
  assert.deepEqual([items[0].date, items[0].time, items[0].matterId, items[0].title], ["2026-11-20", "14:00", "hoag", "Hearing"]);
  assert.deepEqual([items[1].time, items[1].matterId], ["15:00", "rs"]);
});

test("one line, or a paragraph, stays one entry", () => {
  assert.equal(splitCaptureLines("Tia - call with OC tomorrow 2:30", TODAY, MATTERS), null);
  assert.equal(
    splitCaptureLines("Thinking about the Hoag strategy more broadly.\nWe should probably revisit the expert plan before the hearing.", TODAY, MATTERS),
    null
  );
});

test("leading times", () => {
  assert.equal(leadingTime("4:30 - x")!.time, "16:30");
  assert.equal(leadingTime("9:15 call")!.time, "09:15");
  assert.equal(leadingTime("12:00 lunch")!.time, "12:00");
  assert.equal(leadingTime("12 am x")!.time, "00:00");
  assert.equal(leadingTime("8 pm dinner")!.time, "20:00");
  assert.equal(leadingTime("3 depositions to prep"), null);
});

test("matter rules: exact words with any separator, X/Gen = the client's own case, else no match", () => {
  assert.deepEqual(matchMatter("Cedars/Tia", MATTERS), { id: "tia", name: "Cedars - Tia" });
  assert.deepEqual(matchMatter("RS/Falero", MATTERS), { id: "falero", name: "RS - Falero" });
  assert.deepEqual(matchMatter("RS / Gen", MATTERS), { id: "rs", name: "Ryan Seacrest" });
  assert.ok("problem" in matchMatter("COLA/Hernandez", MATTERS));
  assert.ok("problem" in matchMatter("COLA/Gen", MATTERS)); // no standalone COLA case
});

test("Capture on the Today page: a dateless task lands on today; nothing else changes", async () => {
  const { defaultCaptureDate } = await import("./capture-lines.ts");
  const today = "2026-11-30";
  // "Espino - Review M/C letter p1" typed on Today: a task with no date → today
  assert.equal(defaultCaptureDate("task", null, true, today), today);
  assert.equal(defaultCaptureDate("task", "2026-12-04", true, today), "2026-12-04"); // its own date wins
  assert.equal(defaultCaptureDate("task", null, false, today), null); // other screens: unchanged (Inbox)
  assert.equal(defaultCaptureDate("event", null, true, today), null);
  assert.equal(defaultCaptureDate("log", null, true, today), null);
});

test("new case: parsing, the sheet-style billing name, and linking to an existing Clients row", async () => {
  const { parseNewCase, billingNameFor, proposeBillingNames } = await import("./capture-lines.ts");
  assert.deepEqual(parseNewCase("new case: COLA - Espino, billable, tenths"), { name: "COLA - Espino", billable: true, increment: 0.1 });
  assert.deepEqual(parseNewCase("New matter: HOI v. Hoag, non-billable, quarters"), { name: "HOI v. Hoag", billable: false, increment: 0.25 });
  assert.deepEqual(parseNewCase("new case: COLA - Santana"), { name: "COLA - Santana", billable: null, increment: null });
  assert.equal(parseNewCase("Espino - review new case law p1"), null); // a plain task never creates a case
  assert.equal(parseNewCase("COLA - Espino, billable, tenths"), null);
  // A dash or en dash in place of the colon.
  assert.deepEqual(parseNewCase("New case - COLA/Zir Cooper, tenths"), { name: "COLA/Zir Cooper", billable: null, increment: 0.1 });
  assert.deepEqual(parseNewCase("new matter – HOI v. Hoag, billable, quarters"), { name: "HOI v. Hoag", billable: true, increment: 0.25 });
  assert.equal(billingNameFor("COLA/Zir Cooper"), "COLA/Zir Cooper");
  assert.equal(billingNameFor("COLA - Espino"), "COLA/Espino");
  assert.equal(billingNameFor("HOI v. Hoag"), "HOI/Hoag");
  // COLA/Espino already on the Clients tab → it's the match, so no new row is needed.
  const [p] = proposeBillingNames(
    [{ id: "new", name: "COLA - Espino", client: "COLA" }],
    [{ name: "COLA/Espino", active: true, aliases: [] }, { name: "COLA/Espinoza", active: true, aliases: [] }]
  );
  assert.equal(p.proposal, "COLA/Espino");
});
