import { normalizeKey } from "./store-registry";

export type EmployeeImportRow = {
  full_name: string;
  store_id: string;
  position_id: string;
  registration?: string | null | undefined;
  cpf?: string | null | undefined;
};
type ExistingEmployee = Omit<EmployeeImportRow, "position_id"> & { id: string; position_id: string | null };
type EmployeeWrite = Omit<EmployeeImportRow, "registration" | "cpf"> & { registration: string | null; cpf: string | null };
const digits = (value: string | null | undefined) => (value ?? "").replace(/\D/g, "");

/** Plan the entire batch before writing; conflicting identities never create another person. */
export function planEmployeeImport(rows: EmployeeImportRow[], existing: ExistingEmployee[]) {
  const records = existing.map((employee) => ({ ...employee }));
  const inserts: EmployeeWrite[] = [];
  const updates = new Map<string, EmployeeWrite>();
  let skipped = 0;
  for (const row of rows) {
    const registration = normalizeKey(row.registration);
    const cpf = digits(row.cpf);
    const name = normalizeKey(row.full_name);
    const strong = records.filter((employee) =>
      (registration && normalizeKey(employee.registration) === registration) || (cpf && digits(employee.cpf) === cpf));
    const names = records.filter((employee) => normalizeKey(employee.full_name) === name && employee.store_id === row.store_id);
    const candidates = strong.length ? strong : names;
    if (candidates.length > 1) throw new Error(`Identificação conflitante para ${row.full_name}. Confira matrícula e CPF.`);
    const employee = candidates[0];
    if (!employee && records.some((item) => normalizeKey(item.full_name) === name)) {
      throw new Error(`Já existe ${row.full_name} em outra loja. Informe a matrícula ou CPF existente para atualizar o vínculo.`);
    }
    if (employee && ((cpf && employee.cpf && digits(employee.cpf) !== cpf) ||
      (registration && employee.registration && normalizeKey(employee.registration) !== registration))) {
      throw new Error(`Matrícula ou CPF divergente para ${row.full_name}. Confira o cadastro existente.`);
    }
    const patch = {
      full_name: row.full_name.trim(), store_id: row.store_id, position_id: row.position_id,
      registration: row.registration?.trim() || employee?.registration || null,
      cpf: cpf || employee?.cpf || null,
    };
    if (employee) {
      if (employee.full_name === patch.full_name && employee.store_id === patch.store_id &&
        employee.position_id === patch.position_id && (employee.registration || null) === patch.registration &&
        (employee.cpf || null) === patch.cpf) { skipped += 1; continue; }
      if (employee.id.startsWith("new:")) throw new Error(`Linha repetida com dados diferentes para ${row.full_name}.`);
      updates.set(employee.id, patch);
      Object.assign(employee, patch);
    } else {
      inserts.push(patch);
      records.push({ ...patch, id: `new:${inserts.length}` });
    }
  }
  return { inserts, updates: [...updates].map(([id, patch]) => ({ id, patch })), skipped };
}