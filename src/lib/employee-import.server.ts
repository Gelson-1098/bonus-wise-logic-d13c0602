import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { assertMaster } from "@/lib/users.server";
import { planEmployeeImport } from "./employee-import-plan";

type SupabaseLike = Parameters<typeof assertMaster>[0];

type ImportRow = {
  full_name: string;
  store_id: string;
  position_id: string;
  registration?: string | null | undefined;
  cpf?: string | null | undefined;
};

export async function importEmployees(supabase: SupabaseLike, rows: ImportRow[]) {
  const actor = await assertMaster(supabase);
  const [storeResult, positionResult, employeeResult] = await Promise.all([
    supabaseAdmin.from("stores").select("id"),
    supabaseAdmin.from("positions").select("id"),
    supabaseAdmin.from("employees").select("id,full_name,store_id,position_id,registration,cpf"),
  ]);
  for (const result of [storeResult, positionResult, employeeResult]) {
    if (result.error) throw new Error(`Não foi possível validar o cadastro: ${result.error.message}`);
  }
  const storeIds = new Set((storeResult.data ?? []).map((row) => row.id));
  const positionIds = new Set((positionResult.data ?? []).map((row) => row.id));
  for (const row of rows) {
    if (!storeIds.has(row.store_id) || !positionIds.has(row.position_id)) throw new Error("Loja ou cargo inválido na importação.");
  }
  const plan = planEmployeeImport(rows, employeeResult.data ?? []);
  for (const { id, patch } of plan.updates) {
    const { data, error } = await supabaseAdmin.from("employees").update(patch).eq("id", id).select("id").single();
    if (error || !data) throw new Error(error?.message ?? "Atualização não confirmada.");
  }
  if (plan.inserts.length) {
    const { error } = await supabaseAdmin.from("employees").insert(plan.inserts);
    if (error) throw new Error(error.message);
  }
  const audit = await supabaseAdmin.from("audit_logs").insert({
    user_id: actor.userId || null,
    user_email: actor.email,
    action: "importacao_colaboradores",
    entity: "employees",
    description: `${plan.inserts.length} criado(s); ${plan.updates.length} atualizado(s); ${plan.skipped} sem alteração.`,
  });
  if (audit.error) throw new Error("Cadastros gravados, mas não foi possível registrar a auditoria. Atualize a tela antes de tentar novamente.");
  return { imported: plan.inserts.length, updated: plan.updates.length, skipped: plan.skipped };
}
