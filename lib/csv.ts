/**
 * Spreadsheet export, written as CSV.
 *
 * CSV rather than a real .xlsx: Excel, Sheets, and Numbers all open it
 * natively, and the alternative is a workbook-writing dependency shipped to
 * every browser to produce a table of names and averages. If formatting or
 * multiple sheets are ever needed, that trade changes.
 */

export type CsvValue = string | number | null | undefined;

/**
 * One field, quoted when it has to be.
 *
 * A leading `=`, `+`, `-`, or `@` is prefixed with a single quote. Excel reads
 * those as formulas, so a name like "-Ana" would otherwise arrive as a broken
 * expression, and a hostile display name could arrive as a live one.
 */
export function csvField(value: CsvValue): string {
  if (value === null || value === undefined) return "";
  const text = typeof value === "number"
    ? (Number.isFinite(value) ? String(value) : "")
    : value;
  const guarded = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return /[",\r\n]/.test(guarded) ? `"${guarded.replace(/"/g, '""')}"` : guarded;
}

/** CRLF line endings, which is what Excel expects from a .csv. */
export function toCsv(rows: readonly (readonly CsvValue[])[]): string {
  return rows.map((row) => row.map(csvField).join(",")).join("\r\n");
}

/** Excel reads a .csv as the system codepage unless the BOM says UTF-8. */
export function csvBlob(csv: string): Blob {
  return new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
}

/** A filename that survives every filesystem, ending in .csv. */
export function csvFilename(...parts: readonly string[]): string {
  const name = parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(" - ")
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
  return `${name || "results"}.csv`;
}

/** Hand the finished file to the browser. No-op outside one. */
export function downloadCsv(filename: string, csv: string): void {
  if (typeof document === "undefined") return;
  const url = URL.createObjectURL(csvBlob(csv));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking immediately can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
