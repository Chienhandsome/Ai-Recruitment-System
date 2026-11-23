/**
 * Client-side CSV export utility with UTF-8 BOM support
 * Ensures Vietnamese accents render properly in Microsoft Excel and other spreadsheet software.
 */
export function exportToCsv<T>(
  filename: string,
  rows: T[],
  columns: {
    header: string;
    accessor: (item: T) => string | number | null | undefined;
  }[]
) {
  if (!rows || rows.length === 0) return;

  const headerLine = columns
    .map((c) => `"${c.header.replace(/"/g, '""')}"`)
    .join(",");

  const rowLines = rows.map((row) =>
    columns
      .map((c) => {
        const val = c.accessor(row);
        const str = val == null ? "" : String(val);
        return `"${str.replace(/"/g, '""')}"`;
      })
      .join(",")
  );

  const csvContent = "\uFEFF" + [headerLine, ...rowLines].join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute(
    "download",
    `${filename}_${new Date().toISOString().slice(0, 10)}.csv`
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
