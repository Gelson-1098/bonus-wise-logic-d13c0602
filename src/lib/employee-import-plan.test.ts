import { test } from "node:test";
import { strict as assert } from "node:assert";
import { planEmployeeImport } from "./employee-import-plan";
import { findBenefitStore } from "./benefits-access";

const stores = [{ id: "jaba", name: "Jabaquara", code: "DJABA" }, { id: "spl", name: "Spoleto", code: "SPL" }];
const employee = { id: "person", full_name: "Ana Silva", store_id: "jaba", position_id: "operator", registration: "0007", cpf: null };
test("internal Jabaquara selection resolves its registered ID, never Spoleto", () => {
  assert.equal(findBenefitStore("Jabaquara", stores)?.id, "jaba");
  assert.equal(findBenefitStore("DJABA", stores)?.id, "jaba");
  assert.equal(findBenefitStore("Spoleto Jabaquara", stores)?.id, "spl");
  assert.equal(findBenefitStore("Rua Jabaquara", stores), null);
});
test("Excel updates the existing employee ID and store using registration", () => {
  const plan = planEmployeeImport([{ ...employee, full_name: "Ana Silva Santos", store_id: "spl", position_id: "trainee" }], [employee]);
  assert.equal(plan.inserts.length, 0);
  assert.equal(plan.updates[0]?.id, "person");
  assert.equal(plan.updates[0]?.patch.store_id, "spl");
  assert.equal(plan.updates[0]?.patch.position_id, "trainee");
  assert.equal(employee.store_id, "jaba");
});
test("reimporting unchanged employees creates no duplicates", () => {
  const plan = planEmployeeImport([employee, employee], [employee]);
  assert.equal(plan.inserts.length, 0);
  assert.equal(plan.updates.length, 0);
  assert.equal(plan.skipped, 2);
});
test("same normalized name and store updates while preserving absent identity fields", () => {
  const plan = planEmployeeImport([{ full_name: "ANA SILVA", store_id: "jaba", position_id: "trainee" }], [employee]);
  assert.equal(plan.updates[0]?.patch.registration, "0007");
  assert.equal(plan.inserts.length, 0);
});
test("a name alone cannot move or duplicate someone from another store", () => {
  assert.throws(() => planEmployeeImport([{ full_name: "Ana Silva", store_id: "spl", position_id: "operator" }], [employee]), /outra loja/);
});
test("conflicting CPF and registration are rejected before any writes", () => {
  const other = { ...employee, id: "other", full_name: "Bia", registration: "0008", cpf: "12345678901" };
  assert.throws(() => planEmployeeImport([{ ...employee, cpf: other.cpf }], [employee, other]), /conflitante/);
});
test("duplicate new rows in one workbook only insert once", () => {
  const plan = planEmployeeImport([employee, employee], []);
  assert.equal(plan.inserts.length, 1);
  assert.equal(plan.skipped, 1);
});