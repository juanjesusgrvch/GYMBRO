import assert from "node:assert/strict";
import test from "node:test";
import { gymDate, isExpired, nextRecord, renewUntil } from "../src/lib/rules";

test("la asistencia cambia de día a medianoche en Buenos Aires", () => {
  assert.equal(gymDate(new Date("2026-11-29T02:59:59Z")), "2026-11-28");
  assert.equal(gymDate(new Date("2026-11-29T03:00:00Z")), "2026-11-29");
});

test("renovar parte de hoy o del vencimiento futuro", () => {
  assert.equal(renewUntil("2026-11-28", null, 1), "2026-11-29");
  assert.equal(renewUntil("2026-11-28", "2026-11-01", 7), "2026-12-05");
  assert.equal(renewUntil("2026-11-28", "2026-12-31", 30), "2027-01-30");
  assert.equal(renewUntil("2028-02-27", "2028-02-28", 1), "2028-02-29");
  assert.equal(isExpired("2026-11-28", "2026-11-28"), true);
  assert.equal(isExpired("2026-11-29", "2026-11-28"), false);
});

test("el récord prioriza peso y usa repeticiones para desempatar", () => {
  assert.deepEqual(nextRecord(null, { weight: 0, reps: 12 }), { weight: 0, reps: 12 });
  assert.deepEqual(nextRecord({ weight: 12.5, reps: 8 }, { weight: 12.5, reps: 10 }), { weight: 12.5, reps: 10 });
  assert.deepEqual(nextRecord({ weight: 30, reps: 8 }, { weight: 29, reps: 10 }), { weight: 30, reps: 8 });
});
