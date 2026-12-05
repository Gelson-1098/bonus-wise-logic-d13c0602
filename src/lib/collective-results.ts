import type { CriterionStatus, EngineResult } from "./bonus-engine";

export type CollectiveCriterion = {
  id: string;
  code: string | null;
  name: string;
  metric_type: string;
  comparator: string | null;
  target_value: number | null;
  is_eliminatory: boolean;
};

export type CollectiveResultInput = {
  key: string;
  result_value: number | null;
};

export function collectiveCriterionKey(criterion: Pick<CollectiveCriterion, "code" | "name">) {
  const code = criterion.code?.trim().toLocaleUpperCase("pt-BR");
  return code ? `code:${code}` : `name:${criterion.name.trim().toLocaleUpperCase("pt-BR")}`;
}

/** Somente resultados quantitativos com comparação determinística entram na Central. */
export function isCollectiveCriterion(criterion: CollectiveCriterion) {
  return (
    !criterion.is_eliminatory &&
    criterion.metric_type !== "sim_nao" &&
    criterion.target_value !== null &&
    Number.isFinite(Number(criterion.target_value)) &&
    [">", "<", ">=", "<=", "="].includes(criterion.comparator ?? "")
  );
}

/** Os cadastros atuais usam > e < com o significado de "a partir de" e "até". */
export function collectiveResultStatus(
  criterion: Pick<CollectiveCriterion, "comparator" | "target_value">,
  resultValue: number | null,
): CriterionStatus {
  if (resultValue === null || !Number.isFinite(resultValue) || criterion.target_value === null) {
    return "nao_aplicavel";
  }
  const target = Number(criterion.target_value);
  switch (criterion.comparator) {
    case ">":
    case ">=":
      return resultValue >= target ? "atingiu" : "nao_atingiu";
    case "<":
    case "<=":
      return resultValue <= target ? "atingiu" : "nao_atingiu";
    case "=":
      return resultValue === target ? "atingiu" : "nao_atingiu";
    default:
      return "nao_aplicavel";
  }
}

export function mergeCollectiveResults(
  criteria: CollectiveCriterion[],
  existingResults: EngineResult[],
  collectiveResults: CollectiveResultInput[],
) {
  const inputs = new Map(collectiveResults.map((result) => [result.key, result.result_value]));
  const existing = new Map(existingResults.map((result) => [result.criterion_id, result]));

  return criteria.map((criterion) => {
    const key = collectiveCriterionKey(criterion);
    if (isCollectiveCriterion(criterion) && inputs.has(key)) {
      const resultValue = inputs.get(key) ?? null;
      return {
        criterion_id: criterion.id,
        status: collectiveResultStatus(criterion, resultValue),
        result_value: resultValue,
      };
    }
    return existing.get(criterion.id) ?? {
      criterion_id: criterion.id,
      status: "nao_aplicavel" as const,
      result_value: null,
    };
  });
}
