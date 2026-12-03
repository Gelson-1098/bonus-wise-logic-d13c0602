import { test } from "node:test";
import { strict as assert } from "node:assert";
import { employeeVisibleForFilling } from "./employee-visibility";
test("deactivated employees disappear from all open filling statuses", () => {
  for (const status of ["aberto", "em_preenchimento", "correcao_solicitada", "em_conferencia", "enviado", "estimado"]) {
    assert.equal(employeeVisibleForFilling(false, status), false);
    assert.equal(employeeVisibleForFilling(true, status), true);
  }
});
test("closed approved and paid history remains visible after deactivation", () => {
  for (const status of ["aprovado", "fechado", "pago"]) assert.equal(employeeVisibleForFilling(false, status), true);
});
test("unmatched historical records are never silently removed", () => {
  assert.equal(employeeVisibleForFilling(undefined, "aberto"), true);
});