import test from "node:test";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";
const { calculate, working, dates, progressPercent } = await import(
  "data:text/javascript;base64," +
    Buffer.from(
      buildSync({
        entryPoints: ["src/goals360.ts"],
        write: false,
        format: "esm",
      }).outputFiles[0].contents,
    ).toString("base64")
);
test("Calendario Perú y fechas únicas", () => {
  for (const [m, n] of [
    ["10", 21],
    ["11", 21],
    ["12", 20],
  ])
    assert.equal(dates("2026-" + m).filter((d) => working(d, [])).length, n);
  assert.equal(working("2026-04-03", []), false);
  assert.equal(
    working("2026-12-06", [
      { k: "calendar", d: "2026-12-06", val: "Laborable" },
    ]),
    true,
  );
});
test("Ajustes proporcionales, prioridad, duplicados y aprobación explícita", () => {
  const m = "2026-12-01",
    subject = "a";
  const data = {
    people: [{ id: subject, dep: "X" }],
    entries: [],
    days: [
      [],
      [],
      [
        ["a", "tareo", m, "enviado"],
        ["a", "tareo", m, "aprobado"],
        ["a", "acompanamiento", m, "enviado"],
        ["a", "acompanamiento", m, "enviado"],
      ],
    ],
  };
  const metrics = () => calculate(data, m, "2026-12-16")[0].metrics;
  assert.equal(metrics()[0].due, 10);
  assert.equal(metrics()[0].sent, 1);
  assert.equal(metrics()[2].sent, 1);
  data.entries.push({
    k: "rule",
    module: "salida",
    subject: "X",
    d: m,
    val: "Porcentaje",
    amount: 50,
  });
  assert.equal(metrics()[1].goal, 10);
  data.entries.push({
    k: "rule",
    module: "salida",
    subject,
    d: m,
    val: "Exoneración",
  });
  assert.equal(metrics()[1].goal, 0);
  data.entries.push(...dates(m).map((d) => ({ k: "absence", subject, d })));
  assert.equal(metrics()[0].goal, 0);
  assert.equal(metrics()[2].suggest, 4);
  assert.equal(metrics()[2].goal, 12);
  data.entries.push({ k: "review", subject, amount: 4 });
  assert.equal(metrics()[2].goal, 8);
});

test("RR. HH. compara por código, respeta los omitidos y rechaza filas repetidas", async () => {
  const { createRequire } = await import("node:module");
  const require = createRequire(import.meta.url);
  const output = buildSync({
    entryPoints: ["src/goalImport.ts"],
    bundle: true,
    external: ["exceljs"],
    supported: { "dynamic-import": false },
    platform: "node",
    format: "cjs",
    write: false,
  }).outputFiles[0].text;
  const mod = { exports: {} };
  new Function("module", "require", output)(mod, require);
  const book = new (require("exceljs").Workbook)();
  const sheet = book.addWorksheet("Datos");
  sheet.addRows([
    ["Código", "Fecha", "Estado"],
    ["001", "01/12/2026", "DESCANSO MEDICO"],
    ["001", "02/12/2026", "Asistencia normal"],
  ]);
  const data = {
    people: [{ id: "a", code: "001" }],
    entries: [
      { subject: "a", d: "2026-12-02", k: "absence", val: "Falta" },
      { subject: "a", d: "2026-12-03", k: "absence", val: "Falta" },
    ],
  };
  const read = () =>
    mod.exports.workbook(data, "2026-12-01", {
      size: 100,
      arrayBuffer: () => book.xlsx.writeBuffer(),
    });
  const changes = await read();
  assert.equal(changes.length, 2);
  assert.equal(changes[0].val, "Descanso médico");
  assert.equal(changes[1].remove, true);
  sheet.addRow(["001", "01/12/2026", "Falta"]);
  await assert.rejects(read(), /duplicados/);
});
test("Los días extra suman una vez sin subir la meta ni el avance exigible",()=>{
 const days=["05","09","13","13","25"].flatMap(day=>["tareo","salida","acompanamiento"].map(kind=>["a",kind,"2026-12-"+day,"aprobado"]))
 days.push(["a","tareo","2026-11-01","enviado"])
 const data={people:[{id:"a"}],entries:[],days:[days]}
 const {metrics}=calculate(data,"2026-12-01","2026-12-16")[0]
 assert.deepEqual(metrics.map(x=>[x.sent,x.approved,x.goal]),[[3,3,20],[3,3,20],[3,3,12]])
 assert.equal(metrics[0].due,10)
 assert.deepEqual([20,21,24,26].map(n=>progressPercent(n,20)),[100,105,120,120])
})
