export function employeeVisibleForFilling(active: boolean | null | undefined, periodStatus: string | null | undefined) {
  return active !== false || ["aprovado", "fechado", "pago"].includes(periodStatus ?? "");
}