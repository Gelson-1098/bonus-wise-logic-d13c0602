import { createServerFn } from "@tanstack/react-start";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Database } from "@/integrations/supabase/types";
import { calculateBonus, type EngineCriterion, type EngineResult } from "@/lib/bonus-engine";
import { employeeVisibleForFilling } from "./employee-visibility";
import {
  collectiveCriterionKey,
  collectiveResultStatus,
  isCollectiveCriterion,
  mergeCollectiveResults,
  type CollectiveCriterion,
  type CollectiveResultInput,
} from "./collective-results";

const resultSchema = z.object({
  criterion_id: z.string().uuid(),
  status: z.enum(["atingiu", "nao_atingiu", "nao_aplicavel"]),
  result_value: z.number().nullable().optional(),
  note: z.string().nullable().optional(),
});

const saveSchema = z.object({
  entry_id: z.string().uuid(),
  no_bonus: z.boolean(),
  no_bonus_reason: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  results: z.array(resultSchema),
});

const EDITABLE = ["aberto", "em_preenchimento", "correcao_solicitada", "em_conferencia", "enviado"];
const ENTRY_LINK_EDITABLE = ["aberto", "em_preenchimento", "correcao_solicitada"];

/** Recalcula e persiste o lançamento com a memória de cálculo congelada. */
export const saveEntryCalculation = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => saveSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // O acesso é validado pelas regras de acesso do banco (RLS) com o cliente do usuário.
    const { data: entry, error: entryErr } = await supabase
      .from("employee_period_entries")
      .select(
        "id, period_id, employee_id, store_id, position_id, employees(full_name,active), bonus_periods(id,status,month,year,version_id,store_id)",
      )
      .eq("id", data.entry_id)
      .maybeSingle();
    if (entryErr) throw new Error(entryErr.message);
    if (!entry) throw new Error("Lançamento não encontrado ou sem permissão de acesso.");

    const period = entry.bonus_periods as unknown as {
      id: string;
      status: string;
      month: number;
      year: number;
      version_id: string | null;
    };
    if (!EDITABLE.includes(period.status))
      throw new Error("Período fechado ou aprovado — não é possível alterar o lançamento.");
    if (!employeeVisibleForFilling(entry.employees?.active, period.status)) {
      throw new Error("Colaborador desativado — não é necessário preencher este lançamento.");
    }

    // Regras de bônus e valores-base são confidenciais: lidos no servidor após validar o acesso.
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    const version = await resolveVersion(
      supabaseAdmin,
      period.version_id,
      period.year,
      period.month,
      entry.store_id,
    );
    if (!version) throw new Error(RULE_NOT_CONFIGURED);

    const { data: positionRow } = entry.position_id
      ? await supabaseAdmin
          .from("positions")
          .select("base_value")
          .eq("id", entry.position_id)
          .maybeSingle()
      : { data: null };

    const { data: criteriaRows } = await supabaseAdmin
      .from("bonus_criteria")
      .select(
        "id, code, name, category, weight_pct, value_brl, is_eliminatory, eliminatory_action, target_text, active",
      )
      .eq("version_id", version.id)
      .eq("position_id", entry.position_id ?? "00000000-0000-0000-0000-000000000000")
      .order("sort_order");

    const { data: target } = await supabase
      .from("store_targets")
      .select("target_calculated, target_adjusted, revenue_actual")
      .eq("period_id", period.id)
      .maybeSingle();

    const { data: goal } = await supabase
      .from("store_goals")
      .select("meta_faturamento")
      .eq("store_id", entry.store_id)
      .eq("year", period.year)
      .eq("month", period.month)
      .maybeSingle();

    const criteria = (criteriaRows ?? []) as unknown as EngineCriterion[];
    const results = data.results as EngineResult[];
    const base = (positionRow as { base_value: number | null } | null)?.base_value ?? null;
    const metaValue = target?.target_adjusted ?? goal?.meta_faturamento ?? target?.target_calculated ?? null;


    const output = calculateBonus({
      baseValue: base === null ? null : Number(base),
      minTriggerPct: Number(version.min_trigger_pct),
      alertPct: Number(version.alert_pct),
      targetPct: Number(version.target_pct),
      target: metaValue === null ? null : Number(metaValue),
      revenue: target?.revenue_actual === null || target?.revenue_actual === undefined ? null : Number(target.revenue_actual),
      criteria,
      results,
      noBonus: data.no_bonus,
      noBonusReason: data.no_bonus_reason ?? null,
      versionName: version.name,
    });

    // persiste resultados por critério
    const { error: delErr } = await supabaseAdmin.from("employee_criterion_results").delete().eq("entry_id", data.entry_id);
    if (delErr) throw new Error(delErr.message);
    if (data.results.length > 0) {
      const rows = data.results.map((r) => ({
        entry_id: data.entry_id,
        criterion_id: r.criterion_id,
        status: r.status,
        result_value: r.result_value ?? null,
        note: r.note ?? null,
        value_awarded: output.lines.find((l) => l.criterion_id === r.criterion_id)?.awarded ?? 0,
      }));
      const { error } = await supabaseAdmin.from("employee_criterion_results").insert(rows);
      if (error) throw new Error(error.message);
    }

    const snapshot = {
      version: { id: version.id, name: version.name, min_trigger_pct: version.min_trigger_pct },
      period: { month: period.month, year: period.year },
      target: metaValue,
      revenue: target?.revenue_actual ?? null,
      base_value: base,
      output,
      computed_by: userId,
    };

    const { error: updErr } = await supabaseAdmin
      .from("employee_period_entries")
      .update({
        base_value: base,
        calculated_value: output.total,
        result_status: output.status,
        no_bonus: data.no_bonus,
        no_bonus_reason: data.no_bonus_reason ?? null,
        notes: data.notes ?? null,
        calc_snapshot: snapshot,
        calculated_at: new Date().toISOString(),
        calculated_by: userId,
      })
      .eq("id", data.entry_id);
    if (updErr) throw new Error(updErr.message);

    if (period.status === "aberto") {
      await supabase.from("bonus_periods").update({ status: "em_preenchimento" }).eq("id", period.id);
    }

    await supabase.from("audit_logs").insert({
      user_id: userId,
      action: "calculo_lancamento",
      entity: "employee_period_entries",
      entity_id: data.entry_id,
      store_id: entry.store_id,
      period_id: period.id,
      new_value: String(output.total),
      description: `Lançamento recalculado: ${output.statusLabel} — R$ ${output.total.toFixed(2)}`,
    });

    return { ok: true, output };
  });

const transitionSchema = z.object({
  period_id: z.string().uuid(),
  action: z.enum(["enviar", "aprovar", "reprovar", "solicitar_correcao", "fechar", "reabrir", "pagar"]),
  note: z.string().nullable().optional(),
});

export const transitionPeriod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => transitionSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const { data: isMaster } = await supabase.rpc("is_master");

    const { data: period, error } = await supabase
      .from("bonus_periods")
      .select("id, status, store_id, month, year")
      .eq("id", data.period_id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!period) throw new Error("Período não encontrado ou sem permissão.");

    const masterOnly = ["aprovar", "reprovar", "solicitar_correcao", "fechar", "reabrir", "pagar"];
    if (masterOnly.includes(data.action) && !isMaster)
      throw new Error("Apenas o Master pode conferir, aprovar ou fechar o período.");
    if (data.action === "reabrir" && !data.note?.trim())
      throw new Error("Informe o motivo da reabertura.");

    const now = new Date().toISOString();
    const patch: PeriodPatch = {};
    switch (data.action) {
      case "enviar": {
        const { data: storedEntries, error: entriesError } = await supabase
          .from("employee_period_entries")
          .select("id, result_status, no_bonus, no_bonus_reason,employees(active)")
          .eq("period_id", period.id);
        if (entriesError) throw new Error(entriesError.message);
        const entries = (storedEntries ?? []).filter((entry) => employeeVisibleForFilling(entry.employees?.active, period.status));
        const pending = (entries ?? []).filter((e) => e.result_status === "pendente");
        const missingReason = (entries ?? []).filter((e) => e.no_bonus && !e.no_bonus_reason?.trim());
        if ((entries ?? []).length === 0) throw new Error("Nenhum funcionário lançado neste período.");
        if (pending.length > 0)
          throw new Error(`${pending.length} funcionário(s) ainda estão pendentes de lançamento.`);
        if (missingReason.length > 0)
          throw new Error(`${missingReason.length} funcionário(s) sem bônus estão sem justificativa.`);
        patch.status = "enviado";
        patch.submitted_at = now;
        patch.submitted_by = userId;
        break;
      }
      case "aprovar":
        patch.status = "aprovado";
        patch.reviewed_at = now;
        patch.reviewed_by = userId;
        patch.review_note = data.note ?? null;
        break;
      case "reprovar":
      case "solicitar_correcao":
        patch.status = "correcao_solicitada";
        patch.reviewed_at = now;
        patch.reviewed_by = userId;
        patch.review_note = data.note ?? null;
        break;
      case "fechar":
        patch.status = "fechado";
        patch.closed_at = now;
        patch.closed_by = userId;
        break;
      case "pagar":
        patch.status = "pago";
        patch.paid_at = now;
        break;
      case "reabrir":
        patch.status = "em_preenchimento";
        patch.reopened_at = now;
        patch.reopened_by = userId;
        patch.reopen_reason = data.note ?? null;
        break;
    }

    const { error: updErr } = await supabase.from("bonus_periods").update(patch as never).eq("id", period.id);
    if (updErr) throw new Error(updErr.message);

    await supabase.from("audit_logs").insert({
      user_id: userId,
      action: `periodo_${data.action}`,
      entity: "bonus_periods",
      entity_id: period.id,
      store_id: period.store_id,
      period_id: period.id,
      old_value: period.status,
      new_value: String(patch.status),
      description: data.note ?? null,
    });

    return { ok: true, status: patch.status as string };
  });

const openSchema = z.object({
  store_id: z.string().uuid(),
  year: z.number().int(),
  month: z.number().int().min(1).max(12),
});

const periodScopeSchema = z.object({
  period_id: z.string().uuid(),
});

const addEmployeeSchema = periodScopeSchema.extend({
  employee_id: z.string().uuid(),
});

async function requireEditablePeriod(
  supabase: SupabaseClient<Database>,
  periodId: string,
  action = "adicionar colaboradores",
) {
  const { data: period, error } = await supabase
    .from("bonus_periods")
    .select("id,store_id,month,year,status,version_id")
    .eq("id", periodId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!period) throw new Error("Período não encontrado ou sem permissão de acesso.");
  if (!ENTRY_LINK_EDITABLE.includes(period.status)) {
    throw new Error(`Este período não permite ${action}.`);
  }
  const { data: canAccess, error: accessError } = await supabase.rpc("can_access_store", {
    _store_id: period.store_id,
  });
  if (accessError) throw new Error(accessError.message);
  if (canAccess !== true) throw new Error("Sem permissão para acessar os colaboradores desta loja.");
  return period;
}

/** Lista a base ativa disponível para vínculo manual no período autorizado. */
export const listAvailableEmployeesForPeriod = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => periodScopeSchema.parse(input))
  .handler(async ({ data, context }) => {
    const period = await requireEditablePeriod(context.supabase, data.period_id);
    const { data: linked, error: linkedError } = await context.supabase
      .from("employee_period_entries")
      .select("employee_id")
      .eq("period_id", period.id);
    if (linkedError) throw new Error(linkedError.message);

    const linkedIds = new Set((linked ?? []).map((row) => row.employee_id));
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: employees, error } = await supabaseAdmin
      .from("employees")
      .select("id,full_name,registration,position_id,store_id,positions(name),stores(name)")
      .eq("active", true)
      .order("full_name");
    if (error) throw new Error(error.message);

    return (employees ?? [])
      .filter((employee) => !linkedIds.has(employee.id))
      .map((employee) => ({
        id: employee.id,
        full_name: employee.full_name,
        registration: employee.registration,
        position_name: (employee.positions as unknown as { name: string } | null)?.name ?? null,
        current_store_name: (employee.stores as unknown as { name: string } | null)?.name ?? null,
      }));
  });

/** Vincula um colaborador existente somente à apuração do período informado. */
export const addEmployeeToPeriod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => addEmployeeSchema.parse(input))
  .handler(async ({ data, context }) => {
    const period = await requireEditablePeriod(context.supabase, data.period_id);
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: employee, error: employeeError } = await supabaseAdmin
      .from("employees")
      .select("id,full_name,active,position_id,positions(base_value)")
      .eq("id", data.employee_id)
      .maybeSingle();
    if (employeeError) throw new Error(employeeError.message);
    if (!employee || !employee.active) throw new Error("Colaborador não encontrado ou inativo.");

    const baseValue = (employee.positions as unknown as { base_value: number | null } | null)?.base_value ?? null;
    const { data: entry, error } = await context.supabase
      .from("employee_period_entries")
      .insert({
        period_id: period.id,
        employee_id: employee.id,
        store_id: period.store_id,
        position_id: employee.position_id,
        base_value: baseValue,
      })
      .select("id")
      .single();
    if (error?.code === "23505") throw new Error("Este colaborador já está vinculado a este período.");
    if (error) throw new Error(error.message);

    const { error: auditError } = await context.supabase.from("audit_logs").insert({
      user_id: context.userId,
      action: "colaborador_vinculado_periodo",
      entity: "employee_period_entries",
      entity_id: entry.id,
      store_id: period.store_id,
      period_id: period.id,
      new_value: employee.id,
      description: `${employee.full_name} vinculado manualmente a ${period.month}/${period.year}.`,
    });
    if (auditError) throw new Error(auditError.message);

    return { ok: true, entry_id: entry.id, employee_name: employee.full_name };
  });

const collectiveSaveSchema = periodScopeSchema.extend({
  results: z.array(z.object({
    key: z.string().min(1).max(160),
    result_value: z.number().finite().nullable(),
  })).min(1).max(100),
});

type CollectiveCriterionRow = CollectiveCriterion & EngineCriterion & {
  category: string | null;
  metric_type: string;
  comparator: string | null;
  target_value: number | null;
  target_text: string | null;
  unit: string | null;
  position_id: string | null;
  sort_order: number;
};

const COLLECTIVE_CRITERION_COLUMNS = "id,code,name,category,weight_pct,value_brl,is_eliminatory,eliminatory_action,target_text,active,metric_type,comparator,target_value,unit,position_id,sort_order";

/** Indicadores coletivos e valores já lançados na loja/competência autorizada. */
export const getCollectiveResults = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => periodScopeSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { data: period, error: periodError } = await context.supabase
      .from("bonus_periods")
      .select("id,store_id,month,year,status,version_id")
      .eq("id", data.period_id)
      .maybeSingle();
    if (periodError) throw new Error(periodError.message);
    if (!period) throw new Error("Período não encontrado ou sem permissão de acesso.");

    const { data: storedEntries, error: entriesError } = await context.supabase
      .from("employee_period_entries")
      .select("id,position_id,employees(active)")
      .eq("period_id", period.id);
    if (entriesError) throw new Error(entriesError.message);
    const entries = (storedEntries ?? []).filter((entry) =>
      employeeVisibleForFilling(entry.employees?.active, period.status),
    );
    if (!period.version_id || entries.length === 0) return { criteria: [], employee_count: entries.length };

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: criteriaRows, error: criteriaError } = await supabaseAdmin
      .from("bonus_criteria")
      .select(COLLECTIVE_CRITERION_COLUMNS)
      .eq("version_id", period.version_id)
      .eq("active", true)
      .order("sort_order");
    if (criteriaError) throw new Error(criteriaError.message);

    const criteria = ((criteriaRows ?? []) as unknown as CollectiveCriterionRow[]).filter(isCollectiveCriterion);
    const entryIds = entries.map((entry) => entry.id);
    const { data: storedResults, error: resultsError } = await context.supabase
      .from("employee_criterion_results")
      .select("entry_id,criterion_id,result_value")
      .in("entry_id", entryIds);
    if (resultsError) throw new Error(resultsError.message);

    const groups = new Map<string, CollectiveCriterionRow[]>();
    for (const criterion of criteria) {
      const key = collectiveCriterionKey(criterion);
      groups.set(key, [...(groups.get(key) ?? []), criterion]);
    }

    return {
      employee_count: entries.length,
      criteria: Array.from(groups, ([key, group]) => {
        const criterionIds = new Set(group.map((criterion) => criterion.id));
        const values = Array.from(new Set(
          (storedResults ?? [])
            .filter((result) => criterionIds.has(result.criterion_id) && result.result_value !== null)
            .map((result) => Number(result.result_value)),
        ));
        const first = group[0]!;
        return {
          key,
          name: first.name,
          category: first.category,
          target_text: first.target_text,
          target_value: first.target_value,
          comparator: first.comparator,
          metric_type: first.metric_type,
          unit: first.unit,
          result_value: values.length === 1 ? values[0]! : null,
          mixed: values.length > 1,
        };
      }),
    };
  });

/** Aplica os valores coletivos e recalcula todos os lançamentos ativos com o motor oficial. */
export const saveCollectiveResults = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => collectiveSaveSchema.parse(input))
  .handler(async ({ data, context }) => {
    const period = await requireEditablePeriod(context.supabase, data.period_id, "alterar resultados coletivos");
    const { data: storedEntries, error: entriesError } = await context.supabase
      .from("employee_period_entries")
      .select("id,period_id,employee_id,store_id,position_id,no_bonus,no_bonus_reason,notes,employees(active)")
      .eq("period_id", period.id);
    if (entriesError) throw new Error(entriesError.message);
    const entries = (storedEntries ?? []).filter((entry) =>
      employeeVisibleForFilling(entry.employees?.active, period.status),
    );
    if (entries.length === 0) throw new Error("Nenhum colaborador ativo vinculado a este período.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const version = await resolveVersion(
      supabaseAdmin,
      period.version_id,
      period.year,
      period.month,
      period.store_id,
    );
    if (!version) throw new Error(RULE_NOT_CONFIGURED);

    const { data: criteriaRows, error: criteriaError } = await supabaseAdmin
      .from("bonus_criteria")
      .select(COLLECTIVE_CRITERION_COLUMNS)
      .eq("version_id", version.id)
      .eq("active", true)
      .order("sort_order");
    if (criteriaError) throw new Error(criteriaError.message);
    const allCriteria = (criteriaRows ?? []) as unknown as CollectiveCriterionRow[];
    const inputMap = new Map(data.results.map((result) => [result.key, result.result_value]));
    const hasApplicableInput = allCriteria.some((criterion) =>
      isCollectiveCriterion(criterion) && inputMap.has(collectiveCriterionKey(criterion)),
    );
    if (!hasApplicableInput) throw new Error("Nenhum indicador coletivo válido foi informado.");

    const positionIds = Array.from(new Set(entries.map((entry) => entry.position_id).filter((id): id is string => !!id)));
    const { data: positions, error: positionsError } = positionIds.length > 0
      ? await supabaseAdmin.from("positions").select("id,base_value").in("id", positionIds)
      : { data: [], error: null };
    if (positionsError) throw new Error(positionsError.message);
    const baseByPosition = new Map((positions ?? []).map((position) => [position.id, position.base_value]));

    const [{ data: target, error: targetError }, { data: goal, error: goalError }] = await Promise.all([
      context.supabase.from("store_targets").select("target_calculated,target_adjusted,revenue_actual").eq("period_id", period.id).maybeSingle(),
      context.supabase.from("store_goals").select("meta_faturamento").eq("store_id", period.store_id).eq("year", period.year).eq("month", period.month).maybeSingle(),
    ]);
    if (targetError) throw new Error(targetError.message);
    if (goalError) throw new Error(goalError.message);
    const metaValue = target?.target_adjusted ?? goal?.meta_faturamento ?? target?.target_calculated ?? null;

    const entryIds = entries.map((entry) => entry.id);
    const { data: storedResults, error: resultsError } = await context.supabase
      .from("employee_criterion_results")
      .select("entry_id,criterion_id,status,result_value,note")
      .in("entry_id", entryIds);
    if (resultsError) throw new Error(resultsError.message);
    const resultsByEntry = new Map<string, typeof storedResults>();
    for (const result of storedResults ?? []) {
      resultsByEntry.set(result.entry_id, [...(resultsByEntry.get(result.entry_id) ?? []), result]);
    }

    const calculatedAt = new Date().toISOString();
    for (const entry of entries) {
      const entryCriteria = allCriteria.filter((criterion) => criterion.position_id === entry.position_id);
      const existingResults = resultsByEntry.get(entry.id) ?? [];
      const results = mergeCollectiveResults(
        entryCriteria,
        existingResults as EngineResult[],
        data.results as CollectiveResultInput[],
      );
      const base = entry.position_id ? baseByPosition.get(entry.position_id) ?? null : null;
      const output = calculateBonus({
        baseValue: base === null ? null : Number(base),
        minTriggerPct: Number(version.min_trigger_pct),
        alertPct: Number(version.alert_pct),
        targetPct: Number(version.target_pct),
        target: metaValue === null ? null : Number(metaValue),
        revenue: target?.revenue_actual === null || target?.revenue_actual === undefined ? null : Number(target.revenue_actual),
        criteria: entryCriteria,
        results,
        noBonus: entry.no_bonus,
        noBonusReason: entry.no_bonus_reason,
        versionName: version.name,
      });

      const changedCriteria = entryCriteria.filter((criterion) =>
        isCollectiveCriterion(criterion) && inputMap.has(collectiveCriterionKey(criterion)),
      );
      const rows = changedCriteria.map((criterion) => {
        const result = results.find((item) => item.criterion_id === criterion.id)!;
        return {
          entry_id: entry.id,
          criterion_id: criterion.id,
          status: result.status,
          result_value: result.result_value ?? null,
          note: existingResults.find((item) => item.criterion_id === criterion.id)?.note ?? null,
          value_awarded: output.lines.find((line) => line.criterion_id === criterion.id)?.awarded ?? 0,
        };
      });
      if (rows.length > 0) {
        const { error } = await supabaseAdmin
          .from("employee_criterion_results")
          .upsert(rows, { onConflict: "entry_id,criterion_id" });
        if (error) throw new Error(error.message);
      }

      const snapshot = {
        version: { id: version.id, name: version.name, min_trigger_pct: version.min_trigger_pct },
        period: { month: period.month, year: period.year },
        target: metaValue,
        revenue: target?.revenue_actual ?? null,
        base_value: base,
        output,
        computed_by: context.userId,
      };
      const { error: updateError } = await supabaseAdmin
        .from("employee_period_entries")
        .update({
          base_value: base,
          calculated_value: output.total,
          result_status: output.status,
          calc_snapshot: snapshot,
          calculated_at: calculatedAt,
          calculated_by: context.userId,
        })
        .eq("id", entry.id);
      if (updateError) throw new Error(updateError.message);
    }

    if (period.status === "aberto") {
      const { error } = await context.supabase.from("bonus_periods").update({ status: "em_preenchimento" }).eq("id", period.id);
      if (error) throw new Error(error.message);
    }
    const { error: auditError } = await context.supabase.from("audit_logs").insert({
      user_id: context.userId,
      action: "resultados_coletivos_aplicados",
      entity: "bonus_periods",
      entity_id: period.id,
      store_id: period.store_id,
      period_id: period.id,
      new_value: JSON.stringify(data.results),
      description: `${data.results.length} indicador(es) coletivo(s) aplicado(s) a ${entries.length} colaborador(es).`,
    });
    if (auditError) throw new Error(auditError.message);

    return { ok: true, updated_entries: entries.length, updated_indicators: data.results.length };
  });

/** Abre o período da loja e gera os lançamentos dos funcionários ativos. */
export const openPeriod = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input) => openSchema.parse(input))
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // Só quem tem a loja no escopo pode abrir o período.
    const { data: canAccess } = await supabase.rpc("can_access_store", { _store_id: data.store_id });
    if (canAccess !== true) throw new Error("Sem permissão para abrir o período desta loja.");

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: existing } = await supabase
      .from("bonus_periods")
      .select("id, status, version_id")
      .eq("store_id", data.store_id)
      .eq("year", data.year)
      .eq("month", data.month)
      .maybeSingle();

    const version = await resolveVersion(
      supabaseAdmin,
      existing?.version_id ?? null,
      data.year,
      data.month,
      data.store_id,
    );
    if (!version) throw new Error(RULE_NOT_CONFIGURED);

    let periodId = existing?.id ?? null;
    if (!periodId) {
      const { data: created, error } = await supabase
        .from("bonus_periods")
        .insert({
          store_id: data.store_id,
          year: data.year,
          month: data.month,
          version_id: version.id,
        })
        .select("id")
        .single();
      if (error) throw new Error(error.message);
      periodId = created.id;
      const { data: goal } = await supabase
        .from("store_goals")
        .select("meta_faturamento")
        .eq("store_id", data.store_id)
        .eq("year", data.year)
        .eq("month", data.month)
        .maybeSingle();
      await supabase.from("store_targets").insert({
        period_id: periodId,
        updated_by: userId,
        target_calculated: goal?.meta_faturamento ?? null,
      });
    } else if (!existing?.version_id) {
      const { error } = await supabase
        .from("bonus_periods")
        .update({ version_id: version.id })
        .eq("id", periodId);
      if (error) throw new Error(error.message);
    }


    const { data: employees } = await supabaseAdmin
      .from("employees")
      .select("id, position_id, positions(base_value)")
      .eq("store_id", data.store_id)
      .eq("active", true);

    const { data: entries } = await supabase
      .from("employee_period_entries")
      .select("employee_id")
      .eq("period_id", periodId);
    const have = new Set((entries ?? []).map((e) => e.employee_id));

    const toInsert = (employees ?? [])
      .filter((e) => !have.has(e.id))
      .map((e) => ({
         period_id: periodId,
        employee_id: e.id,
        store_id: data.store_id,
        position_id: e.position_id,
        base_value: (e.positions as unknown as { base_value: number | null } | null)?.base_value ?? null,
      }));
    if (toInsert.length > 0) {
      const { error } = await supabase.from("employee_period_entries").insert(toInsert);
      if (error) throw new Error(error.message);
    }

    return { ok: true, period_id: periodId, created_entries: toInsert.length };
  });

type PeriodPatch = {
  status?: string;
  submitted_at?: string;
  submitted_by?: string;
  reviewed_at?: string;
  reviewed_by?: string;
  review_note?: string | null;
  closed_at?: string;
  closed_by?: string;
  paid_at?: string;
  reopened_at?: string;
  reopened_by?: string;
  reopen_reason?: string | null;
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type SupabaseLike = any;

export const RULE_NOT_CONFIGURED = "REGRA NÃO CONFIGURADA PARA ESTE PERÍODO";
export const MULTIPLE_RULES_CONFIGURED =
  "EXISTEM MÚLTIPLAS VERSÕES VÁLIDAS PARA ESTE PERÍODO — NECESSÁRIA DEFINIÇÃO DO MASTER";

/**
 * Resolução da versão de regras, na ordem obrigatória:
 * 1. versão já vinculada ao período (histórico imutável);
 * 2. loja + ano + mês;
 * 3. loja + ano + trimestre legado;
 * 4. global + ano + mês;
 * 5. global + ano + trimestre legado.
 * Empates são bloqueados e não existe fallback para a versão mais recente.
 */
export async function resolveVersion(
  supabase: SupabaseLike,
  versionId: string | null,
  year: number,
  month: number,
  storeId: string | null = null,
) {
  const COLS = "id,name,min_trigger_pct,alert_pct,target_pct,store_id,year,quarter,month,status";
  if (versionId) {
    const { data, error } = await supabase
      .from("bonus_rule_versions")
      .select(COLS)
      .eq("id", versionId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return data as VersionRow;
    throw new Error("A versão vinculada ao período não foi encontrada.");
  }
  const quarter = Math.floor((month - 1) / 3) + 1;

  const pick = async (scopeStoreId: string | null, exactMonth: number | null) => {
    let query = supabase
      .from("bonus_rule_versions")
      .select(COLS)
      .eq("status", "publicada")
      .eq("year", year);
    query = scopeStoreId ? query.eq("store_id", scopeStoreId) : query.is("store_id", null);
    query = exactMonth === null
      ? query.is("month", null).eq("quarter", quarter)
      : query.eq("month", exactMonth);
    const { data, error } = await query.order("id", { ascending: true }).limit(2);
    if (error) throw new Error(error.message);
    if ((data ?? []).length > 1) throw new Error(MULTIPLE_RULES_CONFIGURED);
    return ((data ?? [])[0] as VersionRow | undefined) ?? null;
  };

  if (storeId) {
    const ownMonth = await pick(storeId, month);
    if (ownMonth) return ownMonth;
    const ownLegacy = await pick(storeId, null);
    if (ownLegacy) return ownLegacy;
  }
  const globalMonth = await pick(null, month);
  if (globalMonth) return globalMonth;
  return await pick(null, null);
}

type VersionRow = {
  id: string;
  name: string;
  min_trigger_pct: number;
  alert_pct: number;
  target_pct: number;
  store_id?: string | null;
  year: number;
  quarter: number;
  month: number | null;
  status: string;
};
