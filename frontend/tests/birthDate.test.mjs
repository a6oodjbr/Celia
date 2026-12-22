import test from "node:test";
import assert from "node:assert/strict";
import { parseBirthDate, displayBirthDate } from "../src/components/birthDate.ts";

const today = "2026-12-22";

test("typed dates and calendar selections share the same API format", () => {
  for (const input of ["3/2/2001", "03-02-2001", "03022001", "٠٣٠٢٢٠٠١", "۰۳/۰۲/۲۰۰۱", "2001-02-03"]) {
    assert.equal(parseBirthDate(input, today), "2001-02-03");
  }
  assert.equal(displayBirthDate("2001-02-03"), "03/02/2001");
  assert.equal(parseBirthDate("29/02/2000", today), "2000-02-29");
  assert.equal(parseBirthDate("22/12/2026", today), today);
});

test("clearing or entering a partial, impossible or out-of-range date prevents submission", () => {
  for (const input of ["", "03/02/", "31/04/2000", "29/02/1900", "31/12/1899", "23/12/2026", "00/00/2000"]) {
    assert.equal(parseBirthDate(input, today), "");
  }
});
