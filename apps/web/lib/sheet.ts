import type { SheetFile } from "@cop/contracts";

const MOST_BYTES = 5_000_000;

/** What someone sees in an Excel cell, as text. Excel keeps 15 digits, so 0.1 + 0.2 is 0.3 here too, and a longer number is written like 1.99e+16 to show that it is not exact. */
export const cellText = (cell: unknown): string =>
  cell instanceof Date ? cell.toISOString().slice(0, 10)
  : typeof cell === "number" ? (Math.abs(cell) >= 1e15 ? cell.toExponential() : String(Number(cell.toPrecision(15))))
  : typeof cell === "string" ? cell.replace(/\s+/g, " ").trim()
  : typeof cell === "boolean" ? String(cell)
  : "";

/** Reads a CSV or Excel file on this device. Nothing is sent. What the file is comes from its first bytes, because names can be wrong. */
export async function readSheetFile(file: Blob): Promise<{ rows: SheetFile; sheet: string | null } | { error: string }> {
  if (file.size > MOST_BYTES) return { error: "This file is larger than 5 MB. Keep only the sheet you need." };
  const start = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (start[0] === 0xd0 && start[1] === 0xcf) return { error: "This is an old Excel file (.xls), or it has a password. In Excel, save it as an Excel Workbook (.xlsx) without a password." };
  if (start[0] !== 0x50 || start[1] !== 0x4b) {
    const text = await file.text();
    return /[\u0000\uFFFD]/.test(text) ? { error: "Some letters in this file can't be read. Save it as .xlsx, or as CSV UTF-8." } : { rows: text, sheet: null };
  }
  try {
    // Loaded only when someone chooses an Excel file. This build needs no web worker, which the content policy would block.
    const { default: readExcel } = await import("read-excel-file/universal-single-thread");
    const sheets = await readExcel(file);
    const used = sheets.find((s) => s.data.some((row) => row.some((cell) => cellText(cell) !== "")));
    if (!used) return { error: "This file is empty." };
    return { rows: used.data.map((row, i) => ({ line: i + 1, cells: row.map(cellText) })), sheet: sheets.length > 1 ? used.sheet : null };
  } catch {
    return { error: "This file can't be read. Open it in Excel or Google Sheets and save it as .xlsx or .csv." };
  }
}
