import { useEffect, useMemo, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { employeeVisibleForFilling } from "@/lib/employee-visibility";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { AlertTriangle, Calculator, CheckCircle2, MessageSquare, Plus, Search, Send, XCircle } from "lucide-react";
import { buildPaymentWhatsApp, copyPaymentText } from "@/lib/payment-whatsapp";
import { supabase } from "@/integrations/supabase/client";
import {
  addEmployeeToPeriod,
  getCollectiveResults,
  listAvailableEmployeesForPeriod,
  openPeriod,
  saveCollectiveResults,
  saveEntryCalculation,
  transitionPeriod,
} from "@/lib/bonus.functions";
import { getEntryRules, getPeriodVersion, listPositionsBasic } from "@/lib/rules.functions";
import { AppShell } from "@/components/app-shell";
import { PeriodPicker } from "@/components/period-picker";
import { useAccess } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  brl,
  pct,
  periodLabel,
  PERIOD_STATUS_LABEL,
  RESULT_STATUS_LABEL,
  resultTone,
  statusTone,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import type { CriterionStatus } from "@/lib/bonus-engine";
import { collectiveResultStatus } from "@/lib/collective-results";

export const Route = createFileRoute("/_authenticated/remuneracao/mensal/lancamentos")({
  head: () => ({
    meta: [
      { title: "Lançamento de resultados | PRISMA" },
      {
        name: "description",
        content:
          "Lance metas, faturamento e indicadores de cada colaborador para o cálculo automático do bônus mensal.",
      },
      { property: "og:title", content: "Lançamento de resultados | PRISMA" },
      { property: "og:description", content: "Lance metas, faturamento e indicadores de cada colaborador para o cálculo automático do bônus mensal." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: LancamentoPage,
});

const EDITABLE = ["aberto", "em_preenchimento", "correcao_solicitada"];

function LancamentoPage() {
  const now = new Date();
  const qc = useQueryClient();
  const { data: access } = useAccess();
  const [period, setPeriod] = useState({ month: now.getMonth() + 1, year: now.getFullYear() });
  const [storeId, setStoreId] = useState<string>("");
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  const [addEmployeeOpen, setAddEmployeeOpen] = useState(false);
  const [copyingPayment, setCopyingPayment] = useState(false);

  const open = useServerFn(openPeriod);
  const transition = useServerFn(transitionPeriod);

  // Gerente enxerga apenas as lojas vinculadas ao próprio usuário; Master vê todas.
  const { data: stores } = useQuery({
    queryKey: ["stores-active", access?.isMaster ?? null, access?.storeIds ?? []],
    enabled: !!access,
    queryFn: async () => {
      let query = supabase.from("stores").select("id,name").eq("active", true).order("name");
      if (!access?.isMaster) {
        if (!access?.storeIds?.length) return [];
        query = query.in("id", access.storeIds);
      }
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      return data;
    },
  });

  useEffect(() => {
    if (!stores || stores.length === 0) return;
    if (!storeId || !stores.some((s) => s.id === storeId)) setStoreId(stores[0]!.id);
  }, [stores, storeId]);

  const periodQuery = useQuery({
    queryKey: ["period", storeId, period.month, period.year],
    enabled: !!storeId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bonus_periods")
        .select(
          "id,status,month,year,review_note,version_id,store_targets(id,base_history,growth_pct,target_calculated,target_adjusted,revenue_actual,tc_actual,manager_note,notes)",
        )
        .eq("store_id", storeId)
        .eq("month", period.month)
        .eq("year", period.year)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
  });

  const periodId = periodQuery.data?.id ?? null;

  const fetchVersion = useServerFn(getPeriodVersion);
  const versionQuery = useQuery({
    queryKey: ["period-version", periodId],
    enabled: !!periodId,
    queryFn: () => fetchVersion({ data: { period_id: periodId! } }),
  });

  const fetchPositions = useServerFn(listPositionsBasic);
  const positionsQuery = useQuery({
    queryKey: ["positions-basic"],
    queryFn: () => fetchPositions(),
  });
  const positionMap = useMemo(
    () => new Map((positionsQuery.data ?? []).map((p) => [p.id, p])),
    [positionsQuery.data],
  );
  const status = periodQuery.data?.status ?? null;
  const editable = !!status && EDITABLE.includes(status);

  const entriesQuery = useQuery({
    queryKey: ["entries", periodId, status],
    enabled: !!periodId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("employee_period_entries")
        .select(
          "id,calculated_value,approved_value,result_status,no_bonus,no_bonus_reason,notes,position_id,base_value,calc_snapshot,employees(full_name,active)",
        )
        .eq("period_id", periodId!);
      if (error) throw new Error(error.message);
      return (data ?? []).filter((entry) => employeeVisibleForFilling(entry.employees?.active, status));
    },
  });

  const goalQuery = useQuery({
    queryKey: ["goal", storeId, period.month, period.year],
    enabled: !!storeId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("store_goals")
        .select("meta_faturamento,meta_tc,growth_fat_pct,growth_tc_pct,base_year")
        .eq("store_id", storeId)
        .eq("year", period.year)
        .eq("month", period.month)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
  });

  const target = (periodQuery.data?.store_targets ?? null) as {
    id: string;
    base_history: number | null;
    growth_pct: number | null;
    target_calculated: number | null;
    target_adjusted: number | null;
    revenue_actual: number | null;
    tc_actual: number | null;
    manager_note: string | null;
  } | null;
  const version = versionQuery.data?.configured ? versionQuery.data : null;
  const missingRule = !!periodId && versionQuery.data?.configured === false;
  const goalMeta = goalQuery.data?.meta_faturamento ?? null;
  const metaValue = target?.target_adjusted ?? goalMeta ?? target?.target_calculated ?? null;
  const attainment =
    metaValue && Number(metaValue) > 0 && target?.revenue_actual !== null && target?.revenue_actual !== undefined
      ? (Number(target.revenue_actual) / Number(metaValue)) * 100
      : null;


  const openMutation = useMutation({
    mutationFn: async () => open({ data: { store_id: storeId, year: period.year, month: period.month } }),
    onSuccess: (r) => {
      toast.success("Período aberto", { description: `${r.created_entries} colaborador(es) carregados.` });
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error("Não foi possível abrir o período", { description: e.message }),
  });

  const submitMutation = useMutation({
    mutationFn: async () => transition({ data: { period_id: periodId!, action: "enviar" } }),
    onSuccess: () => {
      toast.success("Período enviado para conferência do Master.");
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error("Envio bloqueado", { description: e.message }),
  });

  const totals = (entriesQuery.data ?? []).reduce(
    (s, e) => s + Number(e.approved_value ?? e.calculated_value ?? 0),
    0,
  );

  const paymentUnavailable = !entriesQuery.data?.length || !stores?.some((store) => store.id === storeId) ||
    periodQuery.data?.month !== period.month || periodQuery.data?.year !== period.year ||
    entriesQuery.isFetching || positionsQuery.isFetching || periodQuery.isFetching ||
    entriesQuery.isError || positionsQuery.isError || periodQuery.isError || copyingPayment;

  async function copyPayment() {
    if (paymentUnavailable || !entriesQuery.data) return;
    setCopyingPayment(true);
    try {
      const { message } = buildPaymentWhatsApp({
        storeName: stores?.find((s) => s.id === storeId)?.name ?? "Loja",
        month: period.month,
        year: period.year,
        periodStatus: status,
        generatedAt: new Date(),
        entries: entriesQuery.data.map((e) => ({
          ...e,
          name: (e.employees as { full_name: string } | null)?.full_name ?? "—",
          position: (e.position_id && positionMap.get(e.position_id)?.name) || "—",
        })),
      });
      await copyPaymentText(message);
      toast.success("Relação de pagamento copiada!", { description: "Agora é só colar no WhatsApp." });
    } catch (error) {
      toast.error("Não foi possível copiar a relação de pagamento", {
        description: error instanceof Error ? error.message : "Tente novamente.",
      });
    } finally {
      setCopyingPayment(false);
    }
  }

  return (
    <AppShell
      title="Lançamento de resultados"
      description={`${periodLabel(period.month, period.year)} — preencha metas e indicadores`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Select value={storeId} onValueChange={setStoreId}>
            <SelectTrigger className="w-[220px]">
              <SelectValue placeholder="Selecione a loja" />
            </SelectTrigger>
            <SelectContent>
              {(stores ?? []).map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <PeriodPicker month={period.month} year={period.year} onChange={setPeriod} />
        </div>
      }
    >
      {!periodId ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 pt-6">
            <p className="text-sm text-muted-foreground">
              Nenhum período aberto para esta loja em {periodLabel(period.month, period.year)}.
            </p>
            <Button disabled={!storeId || openMutation.isPending} onClick={() => openMutation.mutate()}>
              Abrir período e carregar colaboradores
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className={cn(statusTone(status!))}>
              {PERIOD_STATUS_LABEL[status!] ?? status}
            </Badge>
            {version && (
              <span className="text-xs text-muted-foreground">
                Regras vigentes: {version.name} · gatilho {version.min_trigger_pct}%
              </span>
            )}
            <span className="ml-auto text-sm">
              Total do período: <strong>{brl(totals)}</strong>
            </span>
            {editable && (
              <Button size="sm" onClick={() => submitMutation.mutate()} disabled={submitMutation.isPending}>
                <Send className="size-4" /> Enviar para conferência
              </Button>
            )}
          </div>

          {missingRule && (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" />
              <AlertTitle>REGRA NÃO CONFIGURADA PARA ESTE PERÍODO</AlertTitle>
              <AlertDescription>
                Configure ou vincule uma regra para esta loja e competência antes de calcular o bônus.
              </AlertDescription>
            </Alert>
          )}

          {status === "correcao_solicitada" && periodQuery.data?.review_note && (
            <Alert variant="destructive">
              <AlertTriangle className="size-4" />
              <AlertTitle>Correção solicitada pelo Master</AlertTitle>
              <AlertDescription>{periodQuery.data.review_note}</AlertDescription>
            </Alert>
          )}

          <TargetCard
            targetId={target?.id ?? null}
            periodId={periodId}
            editable={editable}
            isMaster={access?.isMaster ?? false}
            attainment={attainment}
            minTrigger={version?.min_trigger_pct ?? 90}
            goalMeta={goalMeta === null || goalMeta === undefined ? null : Number(goalMeta)}
            goalTc={goalQuery.data?.meta_tc === undefined ? null : Number(goalQuery.data?.meta_tc)}
            note={target?.manager_note ?? null}
            values={{
              target_adjusted: target?.target_adjusted ?? null,
              revenue_actual: target?.revenue_actual ?? null,
              tc_actual: target?.tc_actual ?? null,
            }}
          />

          <CollectiveResultsCard
            periodId={periodId}
            editable={editable}
            configured={!!version}
          />

          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-base">Colaboradores</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-auto min-h-8 whitespace-normal text-left font-medium"
                  onClick={copyPayment}
                  disabled={paymentUnavailable}
                >
                  <MessageSquare className="size-4 shrink-0" /> WHATSAPP — COPIAR PAGAMENTO
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setAddEmployeeOpen(true)}
                  disabled={!editable}
                >
                  <Plus className="size-4" /> Adicionar colaborador
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => openMutation.mutate()}
                  disabled={!editable || openMutation.isPending}
                >
                  Sincronizar colaboradores ativos
                </Button>
              </div>
            </CardHeader>
            <CardContent className="px-0">
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Colaborador</TableHead>
                      <TableHead>Cargo</TableHead>
                      <TableHead className="text-right">Valor base</TableHead>
                      <TableHead>Resultado</TableHead>
                      <TableHead className="text-right">Bônus calculado</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(entriesQuery.data ?? []).map((e) => (
                      <TableRow key={e.id}>
                        <TableCell className="font-medium">
                          {(e.employees as { full_name: string } | null)?.full_name ?? "—"}
                        </TableCell>
                        <TableCell>{(e.position_id && positionMap.get(e.position_id)?.name) || "—"}</TableCell>
                        <TableCell className="text-right">
                          {e.base_value !== null && e.base_value !== undefined
                            ? brl(Number(e.base_value))
                            : (e.position_id && positionMap.get(e.position_id)?.base_value) != null
                              ? brl(Number(positionMap.get(e.position_id!)!.base_value))
                              : "—"}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline" className={cn(resultTone(e.result_status))}>
                            {RESULT_STATUS_LABEL[e.result_status] ?? e.result_status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right font-semibold">
                          {brl(e.approved_value ?? e.calculated_value)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button variant="ghost" size="sm" disabled={missingRule} onClick={() => setOpenEntry(e.id)}>
                            <Calculator className="size-4" /> Lançar
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {(entriesQuery.data ?? []).length === 0 && (
                      <TableRow>
                        <TableCell colSpan={6} className="text-muted-foreground">
                          Nenhum colaborador vinculado. Verifique os cadastros da loja.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {openEntry && (
        <EntryDialog
          entryId={openEntry}
          editable={editable || (access?.isMaster ?? false)}
          onClose={() => setOpenEntry(null)}
        />
      )}
      {periodId && (
        <AddEmployeeDialog
          open={addEmployeeOpen}
          periodId={periodId}
          onOpenChange={setAddEmployeeOpen}
        />
      )}
    </AppShell>
  );
}

type AvailableEmployee = {
  id: string;
  full_name: string;
  registration: string | null;
  position_name: string | null;
  current_store_name: string | null;
};

function AddEmployeeDialog({
  open,
  periodId,
  onOpenChange,
}: {
  open: boolean;
  periodId: string;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const listAvailable = useServerFn(listAvailableEmployeesForPeriod);
  const addEmployee = useServerFn(addEmployeeToPeriod);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const availableQuery = useQuery({
    queryKey: ["available-employees", periodId],
    enabled: open,
    queryFn: () => listAvailable({ data: { period_id: periodId } }),
  });
  const normalizedSearch = search.trim().toLocaleLowerCase("pt-BR");
  const available = (availableQuery.data ?? []) as AvailableEmployee[];
  const filtered = available.filter((employee) => {
    if (!normalizedSearch) return true;
    return [employee.full_name, employee.registration ?? ""]
      .some((value) => value.toLocaleLowerCase("pt-BR").includes(normalizedSearch));
  });

  const mutation = useMutation({
    mutationFn: () => {
      if (!selectedId) throw new Error("Selecione um colaborador.");
      return addEmployee({ data: { period_id: periodId, employee_id: selectedId } });
    },
    onSuccess: async (result) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["entries", periodId] }),
        qc.invalidateQueries({ queryKey: ["available-employees", periodId] }),
      ]);
      toast.success("Colaborador adicionado", { description: `${result.employee_name} agora faz parte desta apuração.` });
      setSearch("");
      setSelectedId(null);
      onOpenChange(false);
    },
    onError: (error: Error) => toast.error("Não foi possível adicionar", { description: error.message }),
  });

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && !mutation.isPending) {
      setSearch("");
      setSelectedId(null);
    }
    onOpenChange(nextOpen);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Adicionar colaborador</DialogTitle>
          <DialogDescription>
            Selecione um colaborador já cadastrado para incluí-lo somente nesta apuração.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Pesquisar por nome ou matrícula"
              className="pl-9"
            />
          </div>
          <div className="max-h-80 space-y-1 overflow-y-auto rounded-md border p-1">
            {availableQuery.isLoading && <p className="p-4 text-sm text-muted-foreground">Carregando colaboradores…</p>}
            {availableQuery.isError && (
              <p className="p-4 text-sm text-destructive">Não foi possível carregar os colaboradores disponíveis.</p>
            )}
            {!availableQuery.isLoading && !availableQuery.isError && filtered.length === 0 && (
              <p className="p-4 text-sm text-muted-foreground">Nenhum colaborador disponível encontrado.</p>
            )}
            {filtered.map((employee) => (
              <Button
                key={employee.id}
                type="button"
                variant={selectedId === employee.id ? "secondary" : "ghost"}
                className="h-auto w-full justify-start px-3 py-2 text-left"
                onClick={() => setSelectedId(employee.id)}
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium">{employee.full_name}</span>
                  <span className="block truncate text-xs font-normal text-muted-foreground">
                    {employee.registration ? `Matrícula ${employee.registration} · ` : ""}
                    {employee.position_name ?? "Cargo não informado"} · {employee.current_store_name ?? "Loja não informada"}
                  </span>
                </span>
              </Button>
            ))}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => handleOpenChange(false)} disabled={mutation.isPending}>
            Cancelar
          </Button>
          <Button onClick={() => mutation.mutate()} disabled={!selectedId || mutation.isPending}>
            {mutation.isPending ? "Adicionando…" : "Adicionar ao período"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type CollectiveCriterionResult = {
  key: string;
  name: string;
  category: string | null;
  target_text: string | null;
  target_value: number | null;
  comparator: string | null;
  metric_type: string;
  unit: string | null;
  result_value: number | null;
  mixed: boolean;
};

function CollectiveResultsCard({
  periodId,
  editable,
  configured,
}: {
  periodId: string;
  editable: boolean;
  configured: boolean;
}) {
  const qc = useQueryClient();
  const fetchResults = useServerFn(getCollectiveResults);
  const saveResults = useServerFn(saveCollectiveResults);
  const [values, setValues] = useState<Record<string, number | null>>({});
  const [dirty, setDirty] = useState<Set<string>>(new Set());

  const resultsQuery = useQuery({
    queryKey: ["collective-results", periodId],
    enabled: configured,
    queryFn: () => fetchResults({ data: { period_id: periodId } }),
  });
  const criteria = (resultsQuery.data?.criteria ?? []) as CollectiveCriterionResult[];

  useEffect(() => {
    if (!resultsQuery.data) return;
    setValues(Object.fromEntries(criteria.map((criterion) => [criterion.key, criterion.result_value])));
    setDirty(new Set());
  }, [resultsQuery.data]);

  const mutation = useMutation({
    mutationFn: async () => {
      const results = Array.from(dirty, (key) => ({ key, result_value: values[key] ?? null }));
      if (results.length === 0) throw new Error("Altere ao menos um resultado coletivo.");
      return saveResults({ data: { period_id: periodId, results } });
    },
    onSuccess: async (result) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["collective-results", periodId] }),
        qc.invalidateQueries({ queryKey: ["entries", periodId] }),
        qc.invalidateQueries({ queryKey: ["entry-detail"] }),
      ]);
      setDirty(new Set());
      toast.success("Resultados coletivos aplicados", {
        description: `${result.updated_indicators} indicador(es) atualizado(s) para ${result.updated_entries} colaborador(es), com o bônus recalculado.`,
      });
    },
    onError: (error: Error) => toast.error("Não foi possível aplicar os resultados", { description: error.message }),
  });

  return (
    <Card>
      <CardHeader className="space-y-1">
        <CardTitle className="text-base">Central de resultados coletivos</CardTitle>
        <p className="text-sm text-muted-foreground">
          Lance uma vez para toda a loja. Faltas, atrasos, presenteísmo e demais critérios eliminatórios continuam individuais.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {!configured ? (
          <p className="text-sm text-muted-foreground">Vincule uma regra válida ao período para lançar os resultados coletivos.</p>
        ) : resultsQuery.isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando indicadores coletivos…</p>
        ) : resultsQuery.isError ? (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" />
            <AlertTitle>Não foi possível carregar os resultados coletivos</AlertTitle>
            <AlertDescription>{resultsQuery.error instanceof Error ? resultsQuery.error.message : "Tente novamente."}</AlertDescription>
          </Alert>
        ) : criteria.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum indicador coletivo com meta numérica configurado para este período.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {criteria.map((criterion) => {
                const value = values[criterion.key] ?? null;
                const status = collectiveResultStatus(criterion, value);
                return (
                  <div key={criterion.key} className="space-y-2 rounded-lg border bg-muted/20 p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <Label htmlFor={`collective-${criterion.key}`} className="font-medium">{criterion.name}</Label>
                        <p className="text-xs text-muted-foreground">
                          {criterion.target_text ?? `${criterion.comparator ?? ""} ${criterion.target_value ?? "—"}${criterion.unit ?? ""}`}
                        </p>
                      </div>
                      {dirty.has(criterion.key) && (
                        <Badge variant="outline" className="shrink-0 text-[10px]">Alterado</Badge>
                      )}
                    </div>
                    <Input
                      id={`collective-${criterion.key}`}
                      type="number"
                      step="0.01"
                      inputMode="decimal"
                      disabled={!editable || mutation.isPending}
                      placeholder={criterion.mixed ? "Valores individuais diferentes" : "Resultado da loja"}
                      value={value ?? ""}
                      onChange={(event) => {
                        const nextValue = event.target.value === "" ? null : Number(event.target.value);
                        setValues((current) => ({ ...current, [criterion.key]: nextValue }));
                        setDirty((current) => new Set(current).add(criterion.key));
                      }}
                    />
                    <p className={cn(
                      "text-xs font-medium",
                      status === "atingiu" && "text-emerald-700 dark:text-emerald-400",
                      status === "nao_atingiu" && "text-destructive",
                    )}>
                      {status === "nao_aplicavel" ? "Não lançado" : status === "atingiu" ? "Atingiu a meta" : "Não atingiu a meta"}
                    </p>
                  </div>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-muted-foreground">
                Aplicação para {resultsQuery.data?.employee_count ?? 0} colaborador(es) ativo(s) vinculado(s) a este período.
              </p>
              {editable && (
                <Button size="sm" onClick={() => mutation.mutate()} disabled={dirty.size === 0 || mutation.isPending}>
                  {mutation.isPending ? "Aplicando e recalculando…" : "Salvar e aplicar a todos"}
                </Button>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function TargetCard({
  targetId,
  periodId,
  editable,
  isMaster,
  attainment,
  minTrigger,
  goalMeta,
  goalTc,
  note,
  values,
}: {
  targetId: string | null;
  periodId: string;
  editable: boolean;
  isMaster: boolean;
  attainment: number | null;
  minTrigger: number;
  goalMeta: number | null;
  goalTc: number | null;
  note: string | null;
  values: Record<string, number | null>;
}) {
  const qc = useQueryClient();
  const [form, setForm] = useState(values);
  const [noteText, setNoteText] = useState(note ?? "");
  useEffect(() => setForm(values), [targetId, JSON.stringify(values)]);
  useEffect(() => setNoteText(note ?? ""), [targetId, note]);

  const save = useMutation({
    mutationFn: async () => {
      const payload = {
        target_calculated: goalMeta,
        target_adjusted: isMaster ? (form['target_adjusted'] ?? null) : (values['target_adjusted'] ?? null),
        revenue_actual: form['revenue_actual'] ?? null,
        tc_actual: form['tc_actual'] ?? null,
        manager_note: noteText.trim() === "" ? null : noteText.trim(),
      };
      const { error } = targetId
        ? await supabase.from("store_targets").update(payload).eq("id", targetId)
        : await supabase.from("store_targets").insert({ period_id: periodId, ...payload });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Realizado e observação atualizados.");
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error("Erro ao salvar", { description: e.message }),
  });

  const tcPct =
    goalTc && goalTc > 0 && form['tc_actual'] !== null && form['tc_actual'] !== undefined
      ? (Number(form['tc_actual']) / goalTc) * 100
      : null;

  const field = (key: string, label: string, hint?: string) => (
    <div className="space-y-1.5">
      <Label htmlFor={key}>{label}</Label>
      <Input
        id={key}
        type="number"
        step="0.01"
        disabled={!editable}
        value={form[key] ?? ""}
        onChange={(e) =>
          setForm((f) => ({ ...f, [key]: e.target.value === "" ? null : Number(e.target.value) }))
        }
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );

  const isEligible = attainment !== null ? attainment >= minTrigger : null;

  return (
    <Card className="border-2">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-base">Meta da loja, realizado e elegibilidade</CardTitle>
          {isEligible !== null && (
            <Badge
              variant={isEligible ? "default" : "destructive"}
              className={cn(
                "px-3 py-1 text-xs font-bold uppercase tracking-wider",
                isEligible ? "bg-emerald-600 hover:bg-emerald-700 text-white" : "bg-destructive text-destructive-foreground",
              )}
            >
              {isEligible ? "ELEGÍVEL" : "INELEGÍVEL"}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Banner de Elegibilidade em Destaque */}
        {isEligible === true && (
          <Alert className="border-emerald-500/50 bg-emerald-50 text-emerald-950 dark:bg-emerald-950/30 dark:text-emerald-200">
            <CheckCircle2 className="size-5 text-emerald-600 dark:text-emerald-400" />
            <div className="space-y-1">
              <AlertTitle className="text-base font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
                <span>LOJA ELEGÍVEL AO BÔNUS</span>
                <Badge className="bg-emerald-600 text-white border-none">ELEGÍVEL</Badge>
              </AlertTitle>
              <AlertDescription className="text-sm text-emerald-800 dark:text-emerald-300">
                A loja atingiu <strong>{attainment?.toFixed(2)}%</strong> da meta de faturamento (gatilho mínimo necessário: <strong>{minTrigger}%</strong>). A unidade está <strong>100% elegível ao valor integral do bônus</strong> para os colaboradores que atingirem os critérios individuais.
              </AlertDescription>
            </div>
          </Alert>
        )}

        {isEligible === false && (
          <Alert variant="destructive" className="border-destructive/60 bg-destructive/10">
            <XCircle className="size-5 text-destructive" />
            <div className="space-y-1">
              <AlertTitle className="text-base font-bold flex items-center gap-2">
                <span>LOJA INELEGÍVEL AO BÔNUS</span>
                <Badge variant="destructive" className="border-none font-bold">INELEGÍVEL</Badge>
              </AlertTitle>
              <AlertDescription className="text-sm">
                A loja atingiu <strong>{attainment?.toFixed(2)}%</strong> da meta de faturamento, ficando abaixo do gatilho mínimo de <strong>{minTrigger}%</strong> (faltaram <strong>{(minTrigger - (attainment ?? 0)).toFixed(2)}%</strong>). Portanto, a loja está <strong>INELEGÍVEL</strong> ao bônus neste período (valor = R$ 0,00).
              </AlertDescription>
            </div>
          </Alert>
        )}

        {isEligible === null && (
          <Alert className="bg-muted/50 border-muted">
            <AlertTriangle className="size-4 text-muted-foreground" />
            <AlertDescription className="text-xs text-muted-foreground">
              Preencha o faturamento realizado da loja abaixo para calcular o percentual de atingimento e apurar a elegibilidade ao bônus (gatilho: {minTrigger}%).
            </AlertDescription>
          </Alert>
        )}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
            <Label className="text-xs text-muted-foreground">Meta de faturamento</Label>
            <p className="text-lg font-bold">{goalMeta === null ? "—" : brl(goalMeta)}</p>
            <p className="text-[11px] text-muted-foreground">Ano anterior + 10%</p>
          </div>
          <div className="space-y-1.5 rounded-lg border bg-muted/20 p-3">
            <Label className="text-xs text-muted-foreground">Meta de TC (Clientes)</Label>
            <p className="text-lg font-bold">
              {goalTc === null ? "—" : Number(goalTc).toLocaleString("pt-BR")}
            </p>
            <p className="text-[11px] text-muted-foreground">Ano anterior + 10%</p>
          </div>
          {field("revenue_actual", "Faturamento realizado (R$)")}
          {field("tc_actual", "TC realizado (Clientes)")}
        </div>

        {/* Indicadores de Atingimento */}
        <div className="grid gap-3 sm:grid-cols-2 rounded-lg border bg-card p-3">
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Atingimento Faturamento:</span>
            <span
              className={cn(
                "font-bold",
                attainment !== null && attainment < minTrigger ? "text-destructive" : "text-emerald-600 dark:text-emerald-400",
              )}
            >
              {pct(attainment)} {attainment !== null ? (attainment >= minTrigger ? "(≥ 90% Gatilho OK)" : "(< 90% Abaixo)") : ""}
            </span>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-muted-foreground">Atingimento TC:</span>
            <span className="font-bold text-foreground">
              {tcPct === null ? "—" : `${tcPct.toFixed(1)}%`} {tcPct !== null ? (tcPct >= minTrigger ? "(≥ 90% OK)" : "") : ""}
            </span>
          </div>
        </div>

        {isMaster && (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {field("target_adjusted", "Meta ajustada (R$)", "Somente o Master — prevalece sobre a meta gerada")}
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="manager_note">Observações da loja</Label>
          <Textarea
            id="manager_note"
            rows={2}
            disabled={!editable}
            placeholder="Registre esclarecimentos sobre o período (obras, feriados, falta de equipe...)"
            value={noteText}
            onChange={(e) => setNoteText(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="text-xs text-muted-foreground text-center w-full sm:w-auto sm:text-left">
            Atingindo <strong>{minTrigger}% ou mais</strong>, a loja torna-se elegível ao <strong>valor cheio do bônus</strong> (sem redução proporcional).
          </div>
          {editable && (
            <Button size="sm" onClick={() => save.mutate()} disabled={save.isPending}>
              Salvar Realizado
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}


type CriterionRow = {
  id: string;
  code: string | null;
  name: string;
  category: string | null;
  weight_pct: number | null;
  value_brl: number | null;
  is_eliminatory: boolean;
  metric_type: string;
  unit: string | null;
  comparator: string | null;
  target_value: number | null;
  target_text: string | null;
  requires_justification: boolean;
};

function EntryDialog({
  entryId,
  editable,
  onClose,
}: {
  entryId: string;
  editable: boolean;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const save = useServerFn(saveEntryCalculation);
  const fetchRules = useServerFn(getEntryRules);
  const [state, setState] = useState<Record<string, { status: CriterionStatus; result_value: number | null; note: string }>>({});
  const [noBonus, setNoBonus] = useState(false);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");

  const { data, isLoading } = useQuery({
    queryKey: ["entry-detail", entryId],
    queryFn: async () => {
      const { data: entry, error } = await supabase
        .from("employee_period_entries")
        .select(
          "id,position_id,no_bonus,no_bonus_reason,notes,calculated_value,result_status,calc_snapshot,base_value,employees(full_name),bonus_periods(version_id,month,year)",
        )
        .eq("id", entryId)
        .single();
      if (error) throw new Error(error.message);

      const rules = await fetchRules({ data: { entry_id: entryId } });

      const { data: results } = await supabase
        .from("employee_criterion_results")
        .select("criterion_id,status,result_value,note")
        .eq("entry_id", entryId);

      return {
        entry,
        configured: rules.configured,
        position_name: rules.position_name,
        criteria: rules.criteria as CriterionRow[],
        results: results ?? [],
      };
    },
  });

  useEffect(() => {
    if (!data) return;
    const next: Record<string, { status: CriterionStatus; result_value: number | null; note: string }> = {};
    for (const c of data.criteria) {
      const r = data.results.find((x) => x.criterion_id === c.id);
      next[c.id] = {
        status: (r?.status as CriterionStatus) ?? "nao_aplicavel",
        result_value: r?.result_value === null || r?.result_value === undefined ? null : Number(r.result_value),
        note: r?.note ?? "",
      };
    }
    setState(next);
    setNoBonus(data.entry.no_bonus);
    setReason(data.entry.no_bonus_reason ?? "");
    setNotes(data.entry.notes ?? "");
  }, [data]);

  const mutation = useMutation({
    mutationFn: async () =>
      save({
        data: {
          entry_id: entryId,
          no_bonus: noBonus,
          no_bonus_reason: reason || null,
          notes: notes || null,
          results: Object.entries(state).map(([criterion_id, v]) => ({
            criterion_id,
            status: v.status,
            result_value: v.result_value,
            note: v.note || null,
          })),
        },
      }),
    onSuccess: (r) => {
      toast.success(`Cálculo atualizado: ${r.output.statusLabel}`, {
        description: brl(r.output.total),
      });
      qc.invalidateQueries();
      onClose();
    },
    onError: (e: Error) => toast.error("Não foi possível salvar", { description: e.message }),
  });

  const snapshot = (data?.entry.calc_snapshot ?? null) as { output?: { reasons?: string[]; alerts?: string[] } } | null;
  const employee = (data?.entry.employees as { full_name: string } | null)?.full_name ?? "";
  const position = data?.position_name ?? "";
  const criteria = data?.criteria ?? [];
  const scoringSum = useMemo(
    () =>
      criteria
        .filter((c) => !c.is_eliminatory && state[c.id]?.status === "atingiu")
        .reduce((s, c) => s + Number(c.value_brl ?? 0), 0),
    [criteria, state],
  );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {employee} <span className="font-normal text-muted-foreground">— {position}</span>
          </DialogTitle>
        </DialogHeader>

        {isLoading ? (
          <p className="text-sm text-muted-foreground">Carregando indicadores…</p>
        ) : data?.configured === false ? (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" />
            <AlertTitle>REGRA NÃO CONFIGURADA PARA ESTE PERÍODO</AlertTitle>
            <AlertDescription>Vincule uma regra válida antes de calcular este lançamento.</AlertDescription>
          </Alert>
        ) : criteria.length === 0 ? (
          <Alert>
            <AlertTriangle className="size-4" />
            <AlertTitle>Sem critérios configurados</AlertTitle>
            <AlertDescription>
              O cargo deste colaborador não possui indicadores na versão de regras do período. Configure em
              “Motor de regras”.
            </AlertDescription>
          </Alert>
        ) : (
          <div className="space-y-4">
            <div className="rounded-md border border-border overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/30">
                    <TableHead className="text-center">Indicador / Critério</TableHead>
                    <TableHead className="text-center">Meta</TableHead>
                    <TableHead className="text-center w-[180px]">Resultado / Situação</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {criteria.map((c) => {
                    const isBinary =
                      (c.target_value === null || c.target_value === undefined) &&
                      (c.unit === null || c.unit === "") &&
                      (c.comparator === null || c.comparator === "");
                    const currentStatus = state[c.id]?.status ?? "nao_aplicavel";

                    return (
                      <TableRow key={c.id} className={cn(
                        currentStatus === "atingiu" && "bg-emerald-50/40 dark:bg-emerald-950/20",
                        currentStatus === "nao_atingiu" && "bg-red-50/40 dark:bg-red-950/20",
                      )}>
                        {/* Indicador — centralizado */}
                        <TableCell className="text-center">
                          <p className="font-medium">{c.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {c.category ?? "—"}
                            {c.is_eliminatory && " · eliminatório"}
                            {c.weight_pct !== null && ` · peso ${Number(c.weight_pct)}%`}
                          </p>
                        </TableCell>

                        {/* Meta — centralizada */}
                        <TableCell className="text-center text-xs text-muted-foreground">
                          {c.target_text ??
                            (c.target_value !== null ? `${c.comparator ?? ""} ${c.target_value}${c.unit ?? ""}` : "—")}
                        </TableCell>

                        {/* Resultado / Situação */}
                        <TableCell>
                          {isBinary ? (
                            // Critério binário → botões SIM / NÃO
                            <div className="flex flex-col items-center gap-2">
                              <div className="flex gap-2">
                                <button
                                  type="button"
                                  disabled={!editable}
                                  onClick={() =>
                                    setState((s) => ({
                                      ...s,
                                      [c.id]: {
                                        result_value: 1,
                                        note: s[c.id]?.note ?? "",
                                        status: "atingiu",
                                      },
                                    }))
                                  }
                                  className={cn(
                                    "px-4 py-1.5 rounded-md text-sm font-bold border-2 transition-all",
                                    currentStatus === "atingiu"
                                      ? "bg-emerald-600 border-emerald-600 text-white shadow-sm"
                                      : "border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-700 dark:text-emerald-400 dark:hover:bg-emerald-950/30",
                                    !editable && "opacity-50 cursor-not-allowed",
                                  )}
                                >
                                  ✓ SIM
                                </button>
                                <button
                                  type="button"
                                  disabled={!editable}
                                  onClick={() =>
                                    setState((s) => ({
                                      ...s,
                                      [c.id]: {
                                        result_value: 0,
                                        note: s[c.id]?.note ?? "",
                                        status: "nao_atingiu",
                                      },
                                    }))
                                  }
                                  className={cn(
                                    "px-4 py-1.5 rounded-md text-sm font-bold border-2 transition-all",
                                    currentStatus === "nao_atingiu"
                                      ? "bg-red-600 border-red-600 text-white shadow-sm"
                                      : "border-red-300 text-red-700 hover:bg-red-50 dark:border-red-700 dark:text-red-400 dark:hover:bg-red-950/30",
                                    !editable && "opacity-50 cursor-not-allowed",
                                  )}
                                >
                                  ✕ NÃO
                                </button>
                              </div>
                              {currentStatus === "nao_aplicavel" && (
                                <span className="text-[10px] text-muted-foreground">Não lançado</span>
                              )}
                            </div>
                          ) : (
                            // Critério quantitativo → input numérico + select de situação
                            <div className="flex flex-col gap-1.5">
                              <Input
                                type="number"
                                step="0.01"
                                disabled={!editable}
                                placeholder="Valor"
                                value={state[c.id]?.result_value ?? ""}
                                onChange={(e) =>
                                  setState((s) => ({
                                    ...s,
                                    [c.id]: {
                                      status: s[c.id]?.status ?? "nao_aplicavel",
                                      note: s[c.id]?.note ?? "",
                                      result_value: e.target.value === "" ? null : Number(e.target.value),
                                    },
                                  }))
                                }
                              />
                              <Select
                                disabled={!editable}
                                value={currentStatus}
                                onValueChange={(v) =>
                                  setState((s) => ({
                                    ...s,
                                    [c.id]: {
                                      result_value: s[c.id]?.result_value ?? null,
                                      note: s[c.id]?.note ?? "",
                                      status: v as CriterionStatus,
                                    },
                                  }))
                                }
                              >
                                <SelectTrigger className={cn(
                                  "text-xs h-7",
                                  currentStatus === "atingiu" && "border-emerald-500 text-emerald-700 dark:text-emerald-400",
                                  currentStatus === "nao_atingiu" && "border-red-500 text-red-700 dark:text-red-400",
                                )}>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="atingiu">✓ Atingiu</SelectItem>
                                  <SelectItem value="nao_atingiu">✕ Não atingiu</SelectItem>
                                  <SelectItem value="nao_aplicavel">— Não lançado</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                          )}
                        </TableCell>

                        {/* Valor do critério */}
                        <TableCell className="text-right">
                          <span className={cn(
                            "font-semibold",
                            currentStatus === "atingiu" && !c.is_eliminatory && "text-emerald-600 dark:text-emerald-400",
                            currentStatus === "nao_atingiu" && c.is_eliminatory && "text-red-600 dark:text-red-400",
                          )}>
                            {c.is_eliminatory ? "—" : brl(c.value_brl)}
                          </span>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            <p className="text-sm">
              Prévia dos indicadores atingidos: <strong>{brl(scoringSum)}</strong>
            </p>

            <div className="flex items-center justify-between rounded-md border border-border p-3">
              <div>
                <p className="text-sm font-medium">Não receberá bônus neste período</p>
                <p className="text-xs text-muted-foreground">Exige justificativa registrada em auditoria.</p>
              </div>
              <Switch checked={noBonus} onCheckedChange={setNoBonus} disabled={!editable} />
            </div>

            {noBonus && (
              <div className="space-y-1.5">
                <Label htmlFor="reason">Justificativa</Label>
                <Textarea
                  id="reason"
                  value={reason}
                  disabled={!editable}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="notes">Observações</Label>
              <Textarea id="notes" value={notes} disabled={!editable} onChange={(e) => setNotes(e.target.value)} />
            </div>

            {snapshot?.output?.reasons && snapshot.output.reasons.length > 0 && (
              <Alert>
                <AlertTitle>Memória do último cálculo</AlertTitle>
                <AlertDescription>
                  <ul className="list-disc pl-4">
                    {snapshot.output.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </AlertDescription>
              </Alert>
            )}

            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={onClose}>
                Fechar
              </Button>
              <Button disabled={!editable || mutation.isPending} onClick={() => mutation.mutate()}>
                <Calculator className="size-4" /> Calcular e salvar
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
