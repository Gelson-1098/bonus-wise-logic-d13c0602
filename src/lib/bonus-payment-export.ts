import * as XLSX from "xlsx";
import { periodLabel } from "./format";
import { paymentBreakdown, type PaymentEntry } from "./payment-whatsapp";

export type PaymentExportStore = { store: string; month: number; year: number; entries: PaymentEntry[] };
const MONEY = '"R$" #,##0.00';
const short = (m: number, y: number) => `${["Jan","Fev","Mar","Abr","Mai","Jun","Jul","Ago","Set","Out","Nov","Dez"][m - 1]}/${y}`;

export function buildPaymentRows(groups: PaymentExportStore[]) {
  const rows: (string | number)[][] = [];
  let grand = 0;
  for (const g of [...groups].sort((a, b) => a.store.localeCompare(b.store) || a.year - b.year || a.month - b.month)) {
    let storeCents = 0;
    for (const e of [...g.entries].sort((a, b) => a.name.localeCompare(b.name))) {
      const b = paymentBreakdown(e);
      if (b.situation === "PAGAR") storeCents += Math.round(b.total * 100);
      rows.push([g.store, short(g.month, g.year), e.name, e.position, b.conformity, b.others, b.total, b.situation]);
    }
    rows.push([`TOTAL DA LOJA — ${g.store} (${short(g.month, g.year)})`, "", "", "", "", "", storeCents / 100, ""]);
    rows.push([]);
    grand += storeCents;
  }
  return { rows, grand: grand / 100 };
}

export function createPaymentWorkbook(groups: PaymentExportStore[], range: { start: { month: number; year: number }; end: { month: number; year: number } }) {
  const { rows, grand } = buildPaymentRows(groups);
  const comp = range.start.month === range.end.month && range.start.year === range.end.year
    ? periodLabel(range.start.month, range.start.year)
    : `${periodLabel(range.start.month, range.start.year)} a ${periodLabel(range.end.month, range.end.year)}`;
  const header = ["Loja", "Competência", "Colaborador", "Cargo", "Conformidade e Conduta", "Demais Critérios", "Total a Receber", "Situação"];
  const aoa: (string | number)[][] = [
    ["PAGAMENTO DE BONIFICAÇÕES"], [`Competência / Período: ${comp}`], [], header, ...rows,
    ["TOTAL CONSOLIDADO PARA PAGAMENTO", "", "", "", "", "", grand, ""],
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  for (let r = 4; r < aoa.length; r++) for (const c of [4, 5, 6]) {
    const cell = ws[XLSX.utils.encode_cell({ r, c })];
    if (cell && typeof cell.v === "number") cell.z = MONEY;
  }
  ws["!cols"] = [28, 13, 36, 20, 22, 18, 18, 14].map((wch) => ({ wch }));
  ws["!autofilter"] = { ref: `A4:H${aoa.length - 1}` };
  ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 7 } }, { s: { r: 1, c: 0 }, e: { r: 1, c: 7 } }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "PAGAMENTO DE BONIFICAÇÕES");
  return wb;
}
