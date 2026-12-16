import { reasons, iso, type Entry, type Data } from "./goals360";
const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
export async function workbook(data: Data, m: string, file?: File) {
  const Excel = await import("exceljs");
  const book = new Excel.Workbook();
  if (!file) {
    const sheet = book.addWorksheet("Novedades");
    sheet.addRow(["Código", "Fecha", "Estado"]);
    sheet.columns.forEach((c) => (c.width = 34));
    const guide = book.addWorksheet("Estados");
    guide.addRows(["Asistencia normal", ...reasons].map((s) => [s]));
    guide.getColumn(1).width = 48;
    const roster = book.addWorksheet("Personal");
    roster.addRow(["Código", "Supervisor"]);
    for (const p of data.people) roster.addRow([p.code || "", p.name]);
    roster.columns.forEach((c) => (c.width = 45));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()]));
    a.download = "Novedades-" + m.slice(0, 7) + ".xlsx";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    return [];
  }
  if (file.size > 5e6) throw Error("El archivo supera 5 MB.");
  await book.xlsx.load(await file.arrayBuffer());
  const sheet = book.worksheets[0];
  if (
    !sheet ||
    sheet.rowCount > 5001 ||
    ["codigo", "fecha", "estado"].some(
      (v, i) => norm(sheet.getCell(1, i + 1).text) !== v,
    )
  )
    throw Error("Use la plantilla con hasta 5000 filas.");
  const changes: Entry[] = [],
    seen = new Set<string>();
  sheet.eachRow((row, n) => {
    if (n === 1) return;
    const code = row.getCell(1).text.trim(),
      date = row.getCell(2),
      raw = norm(row.getCell(3).text);
    if (!code && !raw && !date.text) return;
    const people = data.people.filter(
      (p) => code && String(p.code ?? "").trim() === code,
    );
    const d =
      date.value instanceof Date
        ? iso(date.value)
        : date.text.trim().replace(/^(\d\d)\/(\d\d)\/(\d{4})$/, "$3-$2-$1");
    const val = ["Asistencia normal", ...reasons].find((s) => norm(s) === raw);
    if (
      people.length !== 1 ||
      !val ||
      !/^\d{4}-\d\d-\d\d$/.test(d) ||
      !d.startsWith(m.slice(0, 7)) ||
      !Number.isFinite(Date.parse(d)) ||
      iso(new Date(d)) !== d ||
      seen.has(code + d)
    )
      throw Error(
        "Fila " +
          n +
          " inválida. Revise código, fecha del mes, estado o duplicados.",
      );
    seen.add(code + d);
    const subject = people[0].id;
    const prev = data.entries.find(
      (e) => e.k === "absence" && e.subject === subject && e.d === d,
    );
    const remove = val === "Asistencia normal";
    if ((remove && !prev) || (prev?.confirmed && prev.val === val)) return;
    changes.push({
      k: "absence",
      subject,
      d,
      val,
      remove,
      confirmed: true,
      amount: 0,
      module: "",
      note: "Excel RR. HH.",
    });
  });
  return changes;
}
