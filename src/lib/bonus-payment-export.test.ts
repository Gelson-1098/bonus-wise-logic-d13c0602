import { test } from "node:test";
import { strict as assert } from "node:assert";
import { buildPaymentRows } from "./bonus-payment-export";

const entry = (name: string, lines: unknown[], total: number) => ({
  name, position: "Operador", result_status: "calculado", no_bonus: false, approved_value: null, calculated_value: total,
  calc_snapshot: { output: { lines } },
});

test("splits conformity, sums others and excludes eliminated from totals", () => {
  const ok = entry("A", [{ name: "Conformidade e Conduta", status: "atingiu", awarded: 200 }, { name: "iFood", status: "atingiu", awarded: 100 }], 300);
  const out = entry("B", [{ name: "Conformidade e Conduta", status: "nao_atingiu", awarded: 0 }], 0);
  const { rows, grand } = buildPaymentRows([{ store: "Aclimação", month: 11, year: 2026, entries: [ok, out] }]);
  assert.deepEqual(rows[0], ["Aclimação", "Nov/2026", "A", "Operador", 200, 100, 300, "PAGAR"]);
  assert.equal(rows[1]?.[7], "ELIMINADO");
  assert.equal(rows[2]?.[6], 300);
  assert.equal(grand, 300);
});
