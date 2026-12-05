import { test } from "node:test";
import { strict as assert } from "node:assert";
import {
  collectiveResultStatus,
  isCollectiveCriterion,
  mergeCollectiveResults,
  type CollectiveCriterion,
} from "./collective-results";

const ifood: CollectiveCriterion = {
  id: "ifood-id",
  code: "IFOOD",
  name: "Nota iFood",
  metric_type: "nota",
  comparator: ">",
  target_value: 4.5,
  is_eliminatory: false,
};

test("iFood 4,6 atinge a meta coletiva 4,5", () => {
  assert.equal(collectiveResultStatus(ifood, 4.6), "atingiu");
});

test("iFood igual à meta atinge e resultado abaixo não atinge", () => {
  assert.equal(collectiveResultStatus(ifood, 4.5), "atingiu");
  assert.equal(collectiveResultStatus(ifood, 4.4), "nao_atingiu");
});

test("resultado coletivo vazio fica não lançado, sem NaN", () => {
  assert.equal(collectiveResultStatus(ifood, null), "nao_aplicavel");
  assert.equal(collectiveResultStatus(ifood, Number.NaN), "nao_aplicavel");
});

test("faltas e demais eliminatórios não entram na replicação coletiva", () => {
  assert.equal(isCollectiveCriterion({ ...ifood, code: "FALTA", is_eliminatory: true }), false);
});

test("mesclagem preserva faltas e demais resultados individuais", () => {
  const absence: CollectiveCriterion = {
    ...ifood,
    id: "falta-id",
    code: "FALTA",
    name: "Faltas",
    metric_type: "sim_nao",
    comparator: null,
    target_value: null,
    is_eliminatory: true,
  };
  const merged = mergeCollectiveResults(
    [ifood, absence],
    [{ criterion_id: "falta-id", status: "nao_atingiu", result_value: 0 }],
    [{ key: "code:IFOOD", result_value: 4.6 }],
  );
  assert.deepEqual(merged[0], { criterion_id: "ifood-id", status: "atingiu", result_value: 4.6 });
  assert.deepEqual(merged[1], { criterion_id: "falta-id", status: "nao_atingiu", result_value: 0 });
});
