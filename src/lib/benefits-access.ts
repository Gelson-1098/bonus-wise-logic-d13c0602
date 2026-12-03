import { findDbStore, normalizeKey, resolveStore } from "@/lib/store-registry";
import type { BenefitEntry } from "@/lib/benefits-types";

function storeIdentity(name: string) {
  const result = resolveStore({ name });
  return result.status === "ok" && result.store
    ? result.store.code
    : name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

/** Internal selectors carry registered names; external ambiguous imports remain strict. */
export function findBenefitStore<T extends { id: string; name: string; code: string | null }>(name: string, stores: T[]): T | null {
  const exact = stores.filter((store) => normalizeKey(store.name) === normalizeKey(name) ||
    (store.code && normalizeKey(store.code) === normalizeKey(name)));
  if (exact.length === 1) return exact[0] ?? null;
  if (exact.length > 1) return null;
  const resolved = resolveStore({ name });
  return resolved.status === "ok" && resolved.store ? findDbStore(resolved.store, stores) : null;
}

export function belongsToBenefitStore(entryName: string, storeName: string) {
  return storeIdentity(entryName) === storeIdentity(storeName);
}

export function benefitPeriodClosed(statuses: Record<string, string>, storeName: string, month: number) {
  return Object.entries(statuses).some(([key, status]) => {
    const separator = key.lastIndexOf("-");
    return status === "fechado" && Number(key.slice(separator + 1)) === month
      && belongsToBenefitStore(key.slice(0, separator), storeName);
  });
}

export function canManageBenefitPeriod(statuses: Record<string, string>, storeName: string, month: number) {
  return !benefitPeriodClosed(statuses, storeName, month);
}

export function assertBenefitEditScope(entries: Pick<BenefitEntry, "id" | "year" | "month">[], input: { id?: string | undefined; year: number; month: number }) {
  if (!input.id) return;
  const existing = entries.find((entry) => entry.id === input.id);
  if (!existing) throw new Error("Lançamento não encontrado. Atualize a tela antes de editar.");
  if (existing.year !== input.year || existing.month !== input.month) {
    throw new Error("A edição deve permanecer na competência original do lançamento.");
  }
}

export function storeBenefitEntries(storeValue: unknown, legacyValue: unknown, year: number, storeName: string): BenefitEntry[] {
  const source = Array.isArray(storeValue) ? storeValue : Array.isArray(legacyValue) ? legacyValue : [];
  return source.filter((entry: BenefitEntry) => entry.year === year && belongsToBenefitStore(entry.storeName, storeName));
}