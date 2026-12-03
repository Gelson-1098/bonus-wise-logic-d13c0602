import { useMemo, useState } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { listPositionsBasic } from "@/lib/rules.functions";
import { toast } from "sonner";
import { Pencil, Plus, Trash2, Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AppShell } from "@/components/app-shell";
import { useAccess } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { brl } from "@/lib/format";
import { EmployeeImportDialog } from "@/components/employee-import-dialog";

export const Route = createFileRoute("/_authenticated/admin/cadastros")({
  beforeLoad: async () => {
    const { data, error } = await supabase.rpc("is_master");
    if (!error && data === true) return;
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) throw redirect({ to: "/remuneracao/mensal/painel" });
    const { data: roles } = await supabase.from("user_roles").select("role").eq("user_id", user.id);
    const isGerente = (roles ?? []).some((r) => r.role === "gerente");
    if (!isGerente) throw redirect({ to: "/remuneracao/mensal/painel" });
  },
  head: () => ({
    meta: [
      { title: "Cadastros | PRISMA" },
      {
        name: "description",
        content: "Gerencie lojas, cargos, valores base e colaboradores elegíveis ao bônus.",
      },
      { property: "og:title", content: "Cadastros | PRISMA" },
      { property: "og:description", content: "Gerencie lojas, cargos, valores base e colaboradores elegíveis ao bônus." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: CadastrosPage,
});

function CadastrosPage() {
  const { data: access } = useAccess();
  const isMaster = access?.isMaster ?? false;
  const canEditEmployees = isMaster || access?.role === "gerente";

  return (
    <AppShell title="Cadastros" description="Lojas, cargos e colaboradores">
      <Tabs defaultValue={isMaster ? "lojas" : "colaboradores"}>
        <TabsList>
          <TabsTrigger value="lojas">Lojas</TabsTrigger>
          <TabsTrigger value="cargos">Cargos</TabsTrigger>
          <TabsTrigger value="colaboradores">Colaboradores</TabsTrigger>
        </TabsList>
        <TabsContent value="lojas" className="mt-4">
          <StoresTab editable={isMaster} />
        </TabsContent>
        <TabsContent value="cargos" className="mt-4">
          <PositionsTab editable={isMaster} />
        </TabsContent>
        <TabsContent value="colaboradores" className="mt-4">
          <EmployeesTab editable={canEditEmployees} />
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}

function StoresTab({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const [openNew, setOpenNew] = useState(false);
  const [form, setForm] = useState({ name: "", code: "", city: "", state: "" });

  const stores = useQuery({
    queryKey: ["stores-all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("stores")
        .select("id,name,code,city,state,active")
        .order("name");
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("stores").insert({
        name: form.name,
        code: form.code || null,
        city: form.city || null,
        state: form.state || null,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Loja cadastrada.");
      setOpenNew(false);
      setForm({ name: "", code: "", city: "", state: "" });
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error("Erro", { description: e.message }),
  });

  const toggle = useMutation({
    mutationFn: async (v: { id: string; active: boolean }) => {
      const { error } = await supabase.from("stores").update({ active: v.active }).eq("id", v.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["stores-all"] }),
  });

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle className="text-base">{stores.data?.length ?? 0} loja(s)</CardTitle>
        {editable && (
          <Button size="sm" onClick={() => setOpenNew(true)}>
            <Plus className="size-4" /> Nova loja
          </Button>
        )}
      </CardHeader>
      <CardContent className="px-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Loja</TableHead>
                <TableHead>Código</TableHead>
                <TableHead>Cidade</TableHead>
                <TableHead>UF</TableHead>
                <TableHead className="w-[90px]">Ativa</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(stores.data ?? []).map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell>{s.code ?? "—"}</TableCell>
                  <TableCell>{s.city ?? "—"}</TableCell>
                  <TableCell>{s.state ?? "—"}</TableCell>
                  <TableCell>
                    <Switch
                      checked={s.active}
                      disabled={!editable}
                      onCheckedChange={(v) => toggle.mutate({ id: s.id, active: v })}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <Dialog open={openNew} onOpenChange={setOpenNew}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nova loja</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {(
              [
                ["name", "Nome"],
                ["code", "Código"],
                ["city", "Cidade"],
                ["state", "UF"],
              ] as const
            ).map(([key, label]) => (
              <div key={key} className="space-y-1.5">
                <Label htmlFor={key}>{label}</Label>
                <Input
                  id={key}
                  value={form[key]}
                  onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                />
              </div>
            ))}
            <Button className="w-full" disabled={!form.name || save.isPending} onClick={() => save.mutate()}>
              Salvar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function PositionsTab({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const [openNew, setOpenNew] = useState(false);
  const [form, setForm] = useState({ name: "", group_name: "", base_value: "" });

  const loadPositions = useServerFn(listPositionsBasic);
  const positions = useQuery({
    queryKey: ["positions-all"],
    queryFn: async () => await loadPositions(),
  });

  const update = useMutation({
    mutationFn: async (v: { id: string; patch: { base_value?: number | null; active?: boolean } }) => {
      const { error } = await supabase.from("positions").update(v.patch).eq("id", v.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["positions-all"] });
      qc.invalidateQueries({ queryKey: ["positions"] });
    },
    onError: (e: Error) => toast.error("Erro", { description: e.message }),
  });

  const save = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("positions").insert({
        name: form.name,
        group_name: form.group_name || null,
        base_value: form.base_value === "" ? null : Number(form.base_value),
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Cargo cadastrado.");
      setOpenNew(false);
      setForm({ name: "", group_name: "", base_value: "" });
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error("Erro", { description: e.message }),
  });

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle className="text-base">{positions.data?.length ?? 0} cargo(s)</CardTitle>
        {editable && (
          <Button size="sm" onClick={() => setOpenNew(true)}>
            <Plus className="size-4" /> Novo cargo
          </Button>
        )}
      </CardHeader>
      <CardContent className="px-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cargo</TableHead>
                <TableHead>Grupo</TableHead>
                <TableHead className="w-[170px]">Valor base (R$)</TableHead>
                <TableHead className="w-[90px]">Ativo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(positions.data ?? []).map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-medium">{p.name}</TableCell>
                  <TableCell>{p.group_name ?? "—"}</TableCell>
                  <TableCell>
                    <Input
                      type="number"
                      step="0.01"
                      defaultValue={p.base_value ?? ""}
                      disabled={!editable}
                      onBlur={(e) =>
                        update.mutate({
                          id: p.id,
                          patch: { base_value: e.target.value === "" ? null : Number(e.target.value) },
                        })
                      }
                    />
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={p.active}
                      disabled={!editable}
                      onCheckedChange={(v) => update.mutate({ id: p.id, patch: { active: v } })}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <Dialog open={openNew} onOpenChange={setOpenNew}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo cargo</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="pname">Nome</Label>
              <Input id="pname" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pgroup">Grupo</Label>
              <Input
                id="pgroup"
                value={form.group_name}
                onChange={(e) => setForm((f) => ({ ...f, group_name: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pbase">Valor base (R$)</Label>
              <Input
                id="pbase"
                type="number"
                step="0.01"
                value={form.base_value}
                onChange={(e) => setForm((f) => ({ ...f, base_value: e.target.value }))}
              />
            </div>
            <Button className="w-full" disabled={!form.name || save.isPending} onClick={() => save.mutate()}>
              Salvar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function EmployeesTab({ editable }: { editable: boolean }) {
  const qc = useQueryClient();
  const [storeFilter, setStoreFilter] = useState("todas");
  const [showInactive, setShowInactive] = useState(false);
  const [openNew, setOpenNew] = useState(false);
  const [openImport, setOpenImport] = useState(false);
  const [editing, setEditing] = useState<{ id: string; full_name: string } | null>(null);
  const [deactivating, setDeactivating] = useState<{ id: string; full_name: string } | null>(null);
  const [form, setForm] = useState({ full_name: "", store_id: "", position_id: "", registration: "", cpf: "" });

  const stores = useQuery({
    queryKey: ["stores-active"],
    queryFn: async () => {
      const { data } = await supabase.from("stores").select("id,name,code").eq("active", true).order("name");
      return data ?? [];
    },
  });
  const { data: access } = useAccess();
  const isMaster = access?.isMaster ?? false;
  const myStores = useQuery({
    queryKey: ["my-stores"],
    enabled: !isMaster,
    queryFn: async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return [] as string[];
      const { data } = await supabase.from("user_stores").select("store_id").eq("user_id", user.id);
      return (data ?? []).map((r) => r.store_id as string);
    },
  });
  const visibleStores = useMemo(() => {
    const all = stores.data ?? [];
    if (isMaster) return all;
    const allowed = new Set(myStores.data ?? []);
    return all.filter((s) => allowed.has(s.id));
  }, [stores.data, isMaster, myStores.data]);
  const loadPositions = useServerFn(listPositionsBasic);
  const positions = useQuery({
    queryKey: ["positions"],
    queryFn: async () => await loadPositions(),
  });
  const baseByPosition = useMemo(() => {
    const map = new Map<string, number | null>();
    for (const p of positions.data ?? []) map.set(p.id, p.base_value as number | null);
    return map;
  }, [positions.data]);

  const employees = useQuery({
    queryKey: ["employees", storeFilter, showInactive],
    queryFn: async () => {
      let q = supabase
        .from("employees")
        .select("id,full_name,registration,cpf,active,bonus_eligible,store_id,position_id,stores(name)")
        .order("full_name");
      if (storeFilter !== "todas") q = q.eq("store_id", storeFilter);
      if (!showInactive) q = q.eq("active", true);
      const { data, error } = await q;
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });

  const update = useMutation({
    mutationFn: async (v: {
      id: string;
      patch: { full_name?: string; active?: boolean; bonus_eligible?: boolean; position_id?: string; store_id?: string };
    }) => {
      const { data, error } = await supabase.from("employees").update(v.patch).eq("id", v.id).select("id").single();
      if (error || !data) throw new Error(error?.message ?? "Alteração não confirmada. Verifique o acesso à loja.");
    },
    onSuccess: () => {
      qc.invalidateQueries();
      setEditing(null);
      setDeactivating(null);
    },
    onError: (e: Error) => toast.error("Erro", { description: e.message }),
  });

  const save = useMutation({
    mutationFn: async () => {
      const { data: existing, error: lookupError } = await supabase.from("employees")
        .select("id,full_name,registration,cpf").eq("store_id", form.store_id);
      if (lookupError) throw new Error(lookupError.message);
      const normalize = (value: string | null) => (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
      if ((existing ?? []).some((employee) => normalize(employee.full_name) === normalize(form.full_name) ||
        (form.registration && normalize(employee.registration) === normalize(form.registration)) ||
        (form.cpf && employee.cpf?.replace(/\D/g, "") === form.cpf.replace(/\D/g, "")))) {
        throw new Error("Colaborador já cadastrado nesta loja. Edite ou reative o cadastro existente.");
      }
      const { error } = await supabase.from("employees").insert({
        full_name: form.full_name,
        store_id: form.store_id,
        position_id: form.position_id || null,
        registration: form.registration || null,
        cpf: form.cpf || null,
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Colaborador cadastrado.");
      setOpenNew(false);
      setForm({ full_name: "", store_id: "", position_id: "", registration: "", cpf: "" });
      qc.invalidateQueries();
    },
    onError: (e: Error) => toast.error("Erro", { description: e.message }),
  });

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <CardTitle className="text-base">{employees.data?.length ?? 0} colaborador(es)</CardTitle>
        <div className="flex flex-wrap items-center gap-2">
          <Label className="flex items-center gap-2 text-xs"><Switch checked={showInactive} onCheckedChange={setShowInactive} />Mostrar inativos</Label>
          <Select value={storeFilter} onValueChange={setStoreFilter}>
            <SelectTrigger className="w-[220px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="todas">Todas as lojas</SelectItem>
              {(visibleStores).map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {editable && (
            <>
              {isMaster && <Button size="sm" variant="outline" onClick={() => setOpenImport(true)}>
                <Upload className="size-4" /> Importar
              </Button>}
              <Button size="sm" onClick={() => setOpenNew(true)}>
                <Plus className="size-4" /> Novo
              </Button>
            </>
          )}
        </div>
      </CardHeader>
      <CardContent className="px-0">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Colaborador</TableHead>
                <TableHead>Loja</TableHead>
                <TableHead className="min-w-[220px]">Cargo</TableHead>
                <TableHead className="text-right">Valor base</TableHead>
                <TableHead className="w-[90px]">Ativo</TableHead>
                <TableHead className="w-[110px]">Elegível</TableHead>
                {editable && <TableHead className="w-[90px] text-right">Ações</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {(employees.data ?? []).map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-1.5">
                      <span>{e.full_name}</span>
                      {editable && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-7"
                          title="Editar nome"
                          onClick={() => setEditing({ id: e.id, full_name: e.full_name })}
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>{(e.stores as { name: string } | null)?.name ?? "—"}</TableCell>
                  <TableCell>
                    <Select
                      value={e.position_id ?? ""}
                      disabled={!editable}
                      onValueChange={(v) => update.mutate({ id: e.id, patch: { position_id: v } })}
                    >
                      <SelectTrigger>
                        <SelectValue placeholder="Sem cargo" />
                      </SelectTrigger>
                      <SelectContent>
                        {(positions.data ?? []).map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="text-right">
                    {e.position_id && baseByPosition.get(e.position_id) != null
                      ? brl(Number(baseByPosition.get(e.position_id)))
                      : "—"}
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={e.active}
                      disabled={!editable}
                      onCheckedChange={(v) => update.mutate({ id: e.id, patch: { active: v } })}
                    />
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={e.bonus_eligible}
                      disabled={!editable}
                      onCheckedChange={(v) => update.mutate({ id: e.id, patch: { bonus_eligible: v } })}
                    />
                  </TableCell>
                  {editable && (
                    <TableCell className="text-right">
                      {e.active && (
                        <Button
                          size="icon"
                          variant="ghost"
                          className="size-7 text-destructive"
                          title="Excluir (desativa preservando o histórico)"
                          onClick={() => setDeactivating({ id: e.id, full_name: e.full_name })}
                        >
                          <Trash2 className="size-3.5" />
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      <Dialog open={!!editing} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Editar nome do colaborador</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="edit-ename">Nome completo</Label>
              <Input
                id="edit-ename"
                value={editing?.full_name ?? ""}
                onChange={(e) => setEditing((cur) => (cur ? { ...cur, full_name: e.target.value } : cur))}
              />
            </div>
            <Button
              className="w-full"
              disabled={!editing?.full_name.trim() || update.isPending}
              onClick={() =>
                editing && update.mutate({ id: editing.id, patch: { full_name: editing.full_name.trim() } })
              }
            >
              Salvar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deactivating} onOpenChange={(open) => !open && setDeactivating(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir colaborador</AlertDialogTitle>
            <AlertDialogDescription>
              {deactivating?.full_name} será desativado e deixará de aparecer no preenchimento aberto de bônus e benefícios.
              Os registros de competências aprovadas, fechadas e pagas serão preservados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={update.isPending}
              onClick={() => deactivating && update.mutate({ id: deactivating.id, patch: { active: false } })}
            >
              Confirmar exclusão
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={openNew} onOpenChange={setOpenNew}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Novo colaborador</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="ename">Nome completo</Label>
              <Input
                id="ename"
                value={form.full_name}
                onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Loja</Label>
              <Select value={form.store_id} onValueChange={(v) => setForm((f) => ({ ...f, store_id: v }))}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {(visibleStores).map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Cargo</Label>
              <Select value={form.position_id} onValueChange={(v) => setForm((f) => ({ ...f, position_id: v }))}>
                <SelectTrigger>
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {(positions.data ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="ereg">Matrícula</Label>
                <Input
                  id="ereg"
                  value={form.registration}
                  onChange={(e) => setForm((f) => ({ ...f, registration: e.target.value }))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ecpf">CPF</Label>
                <Input id="ecpf" value={form.cpf} onChange={(e) => setForm((f) => ({ ...f, cpf: e.target.value }))} />
              </div>
            </div>
            <Button
              className="w-full"
              disabled={!form.full_name || !form.store_id || save.isPending}
              onClick={() => save.mutate()}
            >
              Salvar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <EmployeeImportDialog
        open={openImport}
        onOpenChange={setOpenImport}
        stores={visibleStores}
        positions={positions.data ?? []}
        existing={employees.data ?? []}
        onSaved={() => qc.invalidateQueries()}
      />
    </Card>
  );
}
