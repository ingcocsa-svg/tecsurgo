import { useEffect, useState, useMemo } from "react";
import { supabase } from "./supabase";
import {
  calculate,
  progressPercent,
  dates,
  quarter,
  working,
  holiday,
  reasons,
  modules,
  labels,
  type Data,
  type Entry,
} from "./goals360";
import type { Department, Profile } from "./types";
import { workbook } from "./goalImport";
import "./goals.css";
type Props = {
  profile: Profile;
  deps: Department[];
  sections: Map<string, string>;
  month: string;
  today: string;
};
const tabs = [
  "Resumen",
  "Calendario",
  "Configuración de metas",
  "Ausencias y permisos",
  "Validación RR. HH.",
  "Historial y cierres",
];
const modes = [
  "Automática",
  "Porcentaje",
  "Cantidad fija",
  "Reducción fija",
  "Exoneración",
];
const fmt = (d: string) => d.split("-").reverse().join("/");
const message = (err: unknown) =>
  (err as Error)?.message || "No se pudo completar la operación.";
export default function Goals(props: Props) {
  const m = props.month + "-01";
  const [data, setData] = useState<Data>(),
    [err, error] = useState(""),
    [busy, workingNow] = useState(false),
    [tick, refresh] = useState(0),
    [info, notice] = useState("");
  useEffect(() => {
    let active = true;
    async function fetchData() {
      try {
        if (!supabase) throw Error("Se necesita conexión a Tareo360.");
        const res = await supabase.rpc("read_goals360", { p_month: m });
        if (res.error) throw res.error;
        if (active) setData(res.data);
      } catch (e) {
        if (active) {
          setData(undefined);
          error(message(e));
        }
      } finally {
        if (active) workingNow(false);
      }
    }
    workingNow(true);
    error("");
    void fetchData();
    return () => {
      active = false;
    };
  }, [m, tick]);
  async function save(changes: Partial<Entry>[]) {
    if (!data || busy || !changes.length || !supabase) return;
    workingNow(true);
    error("");
    notice("");
    try {
      const res = await supabase.rpc("write_goals360", {
        p_rev: data.rev,
        p_changes: changes,
      });
      if (res.error) throw res.error;
      notice("Cambios guardados.");
      refresh((t) => t + 1);
    } catch (e) {
      error(message(e));
      workingNow(false);
    }
  }
  return (
    <div className="go360">
      <div className="gbar">
        <strong>
          {new Date(m).toLocaleString("es-PE", {
            month: "long",
            year: "numeric",
            timeZone: "UTC",
          })}{" "}
          · Trimestre {Math.ceil(Number(m.slice(5, 7)) / 3)}
        </strong>
        <span className="gpill">
          {data?.closed.includes(m) ? "Mes cerrado" : "Provisional"}
        </span>
        <button
          disabled={busy}
          onClick={() => {
            notice("");
            refresh((t) => t + 1);
          }}
        >
          {busy ? "Consultando…" : "Actualizar"}
        </button>
      </div>
      {(err || info) && (
        <div role="status" className={err ? "gerr" : "gok"}>
          {err || info}
        </div>
      )}
      {data && <Panel {...props} data={data} save={save} busy={busy} m={m} />}
    </div>
  );
}
function Panel({
  profile,
  deps,
  sections,
  today,
  data,
  save,
  busy,
  m,
}: Props & {
  data: Data;
  save: (c: Partial<Entry>[]) => Promise<void>;
  busy: boolean;
  m: string;
}) {
  const admin = profile.role === "admin",
    self = profile.role === "supervisor";
  const [tab, show] = useState(0),
    [filter, search] = useState(""),
    [dep, byDep] = useState(""),
    [sec, bySec] = useState("");
  const [selected, select] = useState(""),
    [start, from] = useState(m),
    [end, to] = useState(m),
    [reason, why] = useState(reasons[0]);
  const [kind, choose] = useState(0),
    [target, scope] = useState("*"),
    [mode, method] = useState(modes[0]),
    [amount, setAmount] = useState(""),
    [note, setNote] = useState("");
  const [previewRev, setPreviewRev] = useState(-1);
  const [preview, stage] = useState<Entry[]>([]),
    [feedback, say] = useState("");
  const { people, entries, closed } = data,
    months = quarter(m),
    q = months[0],
    locked = closed.includes(m),
    qLocked = closed.includes(months[2]);
  const matrix = useMemo(() => calculate(data, m, today), [data, m, today]);
  const visible = matrix.filter(
    ({ p }) =>
      (!dep || p.dep === dep) &&
      (!sec || p.sec === sec) &&
      p.name.toLowerCase().includes(filter.toLowerCase()),
  );
  const person = matrix.find((r) => r.p.id === selected);
  const days = dates(m),
    last = days.at(-1)!,
    labor = days.filter((d) => working(d, entries));
  const range = days.filter((d) => d >= start && d <= end);
  const name = (id: string) =>
    id === "*"
      ? "Empresa"
      : people.find((p) => p.id === id)?.name ||
        deps.find((p) => p.id === id)?.name ||
        sections.get(id) ||
        "Anterior";
  const abs = entries.filter(
    (e) => e.k === "absence" && e.d >= m && e.d <= last,
  );
  const existing = (e: Partial<Entry>) =>
    abs.find((a) => a.subject === e.subject && a.d === e.d);
  const projection =
    person && tab === 3
      ? calculate(
          {
            ...data,
            people: [person.p],
            entries: [
              ...entries,
              ...range
                .filter((d) => !existing({ subject: selected, d }))
                .map((d) => ({
                  k: "absence",
                  d,
                  subject: selected,
                  val: reason,
                  confirmed: false,
                  module: "",
                  amount: 0,
                  note: "",
                })),
            ],
          },
          m,
          today,
        )[0].metrics
      : null;
  const scopeOptions = (
    <>
      {deps.map((d) => (
        <option key={d.id} value={d.id}>
          {d.name}
        </option>
      ))}
    </>
  );
  const supervisorOptions = people.map((p) => (
    <option key={p.id} value={p.id}>
      {p.name}
    </option>
  ));
  const sectionOptions = Array.from(sections).map(([id, v]) => (
    <option key={id} value={id}>
      {v} · {name(people.find((p) => p.sec === id)?.dep || "")}
    </option>
  ));
  const observations = (
    <label>
      Motivo
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        maxLength={240}
        placeholder="Sin información médica"
      />
    </label>
  );
  function remove(e: Entry) {
    if (
      confirm(
        "¿Retirar " +
          e.val +
          " de " +
          name(e.subject) +
          " del " +
          fmt(e.d) +
          "?",
      )
    )
      void save([{ ...e, remove: true }]);
  }
  function review(id: string, n: number, max: number) {
    const value = prompt(
      "Descuento trimestral de " +
        name(id) +
        " (0 a " +
        max +
        "). Ingrese 0 para mantener la meta.",
      String(Math.min(n, max)),
    );
    if (value === null) return;
    if (!/^\d+$/.test(value) || +value > max)
      return alert("Ingrese una cantidad entera válida.");
    const note = prompt("Motivo de la decisión (mínimo 3 caracteres)");
    if (!note || note.trim().length < 3) return;
    void save([{ subject: id, k: "review", d: q, amount: +value, note }]);
  }
  const filters = (
    <div className="gform">
      <label>
        Buscar supervisor
        <input
          type="search"
          value={filter}
          onChange={(e) => search(e.target.value)}
        />
      </label>
      <label>
        Departamento
        <select
          value={dep}
          onChange={(e) => {
            byDep(e.target.value);
            bySec("");
          }}
        >
          <option value="">Todos</option>
          {scopeOptions}
        </select>
      </label>
      <label>
        Sección
        <select value={sec} onChange={(e) => bySec(e.target.value)}>
          <option value="">Todas</option>
          {sectionOptions}
        </select>
      </label>
    </div>
  );
  const summary = (
    <>
      {!self && filters}
      <div className="gstats">
        {labels.map((l, i) => {
          const total = visible.reduce((s, r) => s + r.metrics[i].goal, 0),
            done = visible.reduce((s,r)=>s+(r.metrics[i].goal ? r.metrics[i].sent : 0),0),
            credited = visible.reduce(
              (s, r) => s + Math.min(r.metrics[i].sent, r.metrics[i].goal * 1.2),
              0,
            );
          return (
            <div key={l}>
              <small>
                {l} · {i === 2 ? "trimestre" : "mes"}
              </small>
              <strong>
                {done} / {total}
              </strong>
              <small>{total ? progressPercent(credited,total)+" % de cumplimiento" : "No aplica"}</small>
              <progress max={120} value={progressPercent(credited,total)} />
            </div>
          );
        })}
      </div>
      <p>
        {labor.length} días laborables · {visible.length} supervisores. Cada
        fecha válida cuenta una vez. Incluye enviados y aprobados. Los fines de semana y feriados suman sin aumentar la meta. El porcentaje se limita al 120 % por supervisor. Se muestran los registros reales.
      </p>
      <div className="gscroll">
        <table>
          <thead>
            <tr>
              <th>Supervisor</th>
              <th>
                Días descontados
                <br />
                mes / trimestre
              </th>
              {labels.map((l) => (
                <th key={l}>{l}</th>
              ))}
              {admin && <th>Descuento trimestral</th>}
            </tr>
          </thead>
          <tbody>
            {visible.map(({ p, metrics, absences, quarterDays, review: r }) => (
              <tr key={p.id}>
                <td>
                  <b>{p.name}</b>
                  <small>
                    {name(p.dep)} · {sections.get(p.sec) || "Sin sección"}
                  </small>
                  {!self && (
                    <button
                      onClick={() => {
                        select(p.id);
                        show(3);
                      }}
                    >
                      Ver novedades
                    </button>
                  )}
                </td>
                <td>
                  {absences} / {quarterDays}
                </td>
                {metrics.map(({ base, goal, sent, due, approved, rule }, i) => (
                  <td key={i}>
                    <b>
                      {goal
                        ? sent +
                          " / " +
                          goal +
                          " · " +
                          progressPercent(sent, goal) +
                          "%"
                        : "No aplica"}
                    </b>
                    <small>
                      Base {base} · {rule?.val || "Automática"}
                    </small>
                    <small>
                      {approved} aprob. · {Math.max(0, due - sent)} pendientes a
                      hoy
                    </small>
                  </td>
                ))}
                {admin && (
                  <td>
                    <small>
                      Sugerido {metrics[2].suggest} ·{" "}
                      {r
                        ? "Aplicado " + r.amount
                        : quarterDays
                          ? "Sin evaluar"
                          : "Sin ajuste"}
                    </small>
                    <button
                      disabled={qLocked}
                      onClick={() =>
                        review(
                          p.id,
                          r?.amount ?? metrics[2].suggest,
                          metrics[2].base,
                        )
                      }
                    >
                      Evaluar
                    </button>
                    {r && <small>{r.note}</small>}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        La meta mensual se ajusta en proporción a los días disponibles. En
        Acompañamiento, la sugerencia se redondea al sumar los tres meses. Solo
        se descuenta lo que aprueba Administración. Los pendientes de metas
        reducidas se estiman según el tiempo transcurrido.
      </p>
    </>
  );
  return (
    <fieldset disabled={busy}>
      <div className="gbar">
        {tabs.map(
          (t, i) =>
            (admin || i === 0 || (i === 3 && !self)) && (
              <button
                key={t}
                aria-pressed={tab === i}
                onClick={() => {
                  show(i);
                  setNote("");
                }}
              >
                {t}
              </button>
            ),
        )}
      </div>
      {tab === 0 && summary}
      {tab === 1 && admin && (
        <>
          <h3>{labor.length} días laborables</h3>
          <p>
            De lunes a viernes, salvo feriados nacionales del Perú. Seleccione
            una fecha para cambiarla solo en este mes.
          </p>
          {observations}
          <div className="gcalendar">
            {["Lu", "Ma", "Mi", "Ju", "Vi", "Sá", "Do"].map((d) => (
              <b key={d}>{d}</b>
            ))}
            {days.map((d, i) => {
              const on = working(d, entries),
                val = on ? "No laborable" : "Laborable";
              return (
                <button
                  key={d}
                  disabled={locked}
                  style={{
                    gridColumnStart: i
                      ? undefined
                      : ((new Date(d).getUTCDay() + 6) % 7) + 1,
                  }}
                  aria-pressed={on}
                  onClick={() => {
                    if (
                      confirm(
                        fmt(d) +
                          " → " +
                          val +
                          " para toda la empresa. ¿Guardar?",
                      )
                    )
                      void save([{ k: "calendar", d, val, note }]);
                  }}
                >
                  {+d.slice(-2)}
                  <small>
                    {on ? "Laborable" : holiday(d) ? "Feriado" : "Libre"}
                  </small>
                </button>
              );
            })}
          </div>
          {entries
            .filter((e) => e.k === "calendar" && days.includes(e.d))
            .map((e) => (
              <p key={e.d}>
                {fmt(e.d)} · {e.val} · {e.note}{" "}
                <button disabled={locked} onClick={() => remove(e)}>
                  Restablecer
                </button>
              </p>
            ))}
        </>
      )}
      {tab === 2 && admin && (
        <>
          <h3>Reglas del periodo</h3>
          <p>
            Prioridad de mayor a menor: supervisor, sección, departamento y
            empresa. Las reglas se aplican al mes seleccionado o al trimestre
            completo en Acompañamiento.
          </p>
          <div className="gform">
            <label>
              Ámbito
              <select value={target} onChange={(e) => scope(e.target.value)}>
                <option value="*">Empresa</option>
                <optgroup label="Departamentos">{scopeOptions}</optgroup>
                <optgroup label="Secciones">{sectionOptions}</optgroup>
                <optgroup label="Supervisores">{supervisorOptions}</optgroup>
              </select>
            </label>
            <label>
              Módulo
              <select value={kind} onChange={(e) => choose(+e.target.value)}>
                {labels.map((l, i) => (
                  <option key={l} value={i}>
                    {l}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Modalidad
              <select value={mode} onChange={(e) => method(e.target.value)}>
                {modes.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
            {modes.slice(1, 4).includes(mode) && (
              <label>
                Valor
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
            )}
            {observations}
            <button
              className="gprimary"
              disabled={
                (kind === 2 ? qLocked : locked) ||
                !note.trim() ||
                (modes.slice(1, 4).includes(mode) &&
                  (!/^\d+$/.test(amount) ||
                    +amount > 100 ||
                    (mode === "Cantidad fija" &&
                      +amount > (kind === 2 ? 92 : labor.length))))
              }
              onClick={() => {
                if (
                  confirm(
                    "¿Aplicar " +
                      mode +
                      " a " +
                      name(target) +
                      " en " +
                      labels[kind] +
                      "?",
                  )
                )
                  void save([
                    {
                      k: "rule",
                      subject: target,
                      d: kind === 2 ? q : m,
                      module: modules[kind],
                      val: mode,
                      amount: modes.slice(1, 4).includes(mode) ? +amount : 0,
                      note,
                    },
                  ]);
              }}
            >
              Guardar regla
            </button>
          </div>
          <p>
            Ingrese un motivo y un valor entero cuando corresponda. Para heredar
            la configuración superior, retire la regla.
          </p>
          {entries
            .filter(
              (e) => e.k === "rule" && (e.d === m || e.module === modules[2]),
            )
            .map((e) => (
              <p key={e.subject + e.module}>
                {name(e.subject)} · {labels[modules.indexOf(e.module)]} ·{" "}
                {e.val} {e.amount || ""} · {e.note}{" "}
                <button
                  disabled={e.module === modules[2] ? qLocked : locked}
                  onClick={() => remove(e)}
                >
                  Retirar
                </button>
              </p>
            ))}
        </>
      )}
      {tab === 3 && !self && (
        <>
          <h3>Registrar una excepción</h3>
          <p>
            Se presume asistencia en cada día laborable. Registre solo novedades
            del mes seleccionado. Si el permiso cruza de mes, registre cada
            tramo en su mes.
          </p>
          <div className="gform">
            <label>
              Supervisor
              <select value={selected} onChange={(e) => select(e.target.value)}>
                <option value="">Seleccionar</option>
                {supervisorOptions}
              </select>
            </label>
            <label>
              Estado
              <select value={reason} onChange={(e) => why(e.target.value)}>
                {reasons.filter((r) => r !== "Feriado").map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            <label>
              Desde
              <input
                type="date"
                min={m}
                max={last}
                value={start}
                onChange={(e) => {
                  from(e.target.value);
                  if (e.target.value > end) to(e.target.value);
                }}
              />
            </label>
            <label>
              Hasta
              <input
                type="date"
                min={start}
                max={last}
                value={end}
                onChange={(e) => to(e.target.value)}
              />
            </label>
            {observations}
            <button
              className="gprimary"
              disabled={
                locked ||
                !person ||
                !days.includes(start) ||
                !days.includes(end) ||
                !range.length ||
                abs.some(
                  (a) =>
                    a.subject === selected &&
                    a.confirmed &&
                    range.includes(a.d),
                )
              }
              onClick={() => {
                const changes = range.map((d) => ({
                  k: "absence",
                  subject: selected,
                  d,
                  val: reason,
                  note,
                }));
                if (
                  confirm(
                    "¿Registrar " +
                      reason +
                      " para " +
                      name(selected) +
                      " del " +
                      fmt(start) +
                      " al " +
                      fmt(end) +
                      "? Se reemplazarán " +
                      changes.filter(existing).length +
                      " novedades provisionales.",
                  )
                )
                  void save(changes);
              }}
            >
              Guardar provisional
            </button>
          </div>
          {person && (
            <div className="gok">
              {
                range.filter(
                  (d) =>
                    labor.includes(d) && !existing({ subject: selected, d }),
                ).length
              }{" "}
              días laborables adicionales a descontar.
              {projection && (
                <p>
                  Tareo {person.metrics[0].goal} → {projection[0].goal} ·
                  Salidas {person.metrics[1].goal} → {projection[1].goal} ·
                  Acompañamiento mantiene {projection[2].goal} hasta la decisión
                  del administrador.
                  {admin &&
                    " Descuento trimestral sugerido: " +
                      projection[2].suggest +
                      "."}
                </p>
              )}
              Las fechas confirmadas se corrigen en Validación RR. HH.
            </div>
          )}
          <h3>Novedades del mes</h3>
          <div className="gscroll">
            <table>
              <tbody>
                {abs
                  .filter((a) => !selected || selected === a.subject)
                  .map((e) => (
                    <tr key={e.subject + e.d}>
                      <td>{name(e.subject)}</td>
                      <td>{fmt(e.d)}</td>
                      <td>{e.val}</td>
                      <td>{e.confirmed ? "Confirmada" : "Provisional"}</td>
                      <td>{labor.includes(e.d) ? "Descuenta" : "Día libre"}</td>
                      <td>
                        <button
                          disabled={locked || e.confirmed}
                          onClick={() => remove(e)}
                        >
                          Retirar
                        </button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tab === 4 && admin && (
        <>
          <h3>Conciliación de Recursos Humanos</h3>
          <p>
            Use la primera hoja de la plantilla con Código, Fecha (DD/MM/AAAA) y
            Estado. Un registro por persona y fecha. «Asistencia normal» retira
            una excepción. Las filas omitidas se mantienen sin cambios.
          </p>
          <div className="gbar">
            <button
              onClick={() =>
                void workbook(data, m).catch((e) => say(message(e)))
              }
            >
              Descargar plantilla Excel
            </button>
            <input
              aria-label="Seleccionar Excel"
              type="file"
              accept=".xlsx"
              disabled={locked}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                stage([]);
                say("Leyendo…");
                try {
                  const changes = await workbook(data, m, file);
                  setPreviewRev(data.rev);
                  stage(changes);
                  say(changes.length + " cambios detectados.");
                } catch (err) {
                  say(message(err));
                }
              }}
            />
          </div>
          <p>{feedback}</p>
          {preview.length > 0 && previewRev !== data.rev && (
            <p>Los datos cambiaron. Vuelva a seleccionar el archivo.</p>
          )}
          {preview.length > 0 && previewRev === data.rev && (
            <>
              <div className="gscroll">
                <table>
                  <thead>
                    <tr>
                      <th>Supervisor</th>
                      <th>Fecha</th>
                      <th>Anterior</th>
                      <th>Excel</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.map((e) => (
                      <tr key={e.subject + e.d}>
                        <td>{name(e.subject)}</td>
                        <td>{fmt(e.d)}</td>
                        <td>{existing(e)?.val || "Sin novedad"}</td>
                        <td>{e.val}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                className="gprimary"
                disabled={locked}
                onClick={() => {
                  if (confirm("¿Confirmar los cambios del Excel?")) {
                    void save(preview);
                    stage([]);
                    say("");
                  }
                }}
              >
                Aplicar {preview.length} cambios
              </button>{" "}
              <button
                onClick={() => {
                  stage([]);
                  say("");
                }}
              >
                Cancelar
              </button>
            </>
          )}
          <h3>Validación individual</h3>
          <div className="gscroll">
            <table>
              <tbody>
                {abs.map((e) => (
                  <tr key={e.subject + e.d}>
                    <td>{name(e.subject)}</td>
                    <td>{fmt(e.d)}</td>
                    <td>{e.val}</td>
                    <td>{e.confirmed ? "Confirmada" : "Provisional"}</td>
                    <td>
                      <button
                        disabled={locked}
                        onClick={() => {
                          if (
                            confirm(
                              "¿Cambiar estado de confirmación de " +
                                name(e.subject) +
                                "?",
                            )
                          )
                            void save([{ ...e, confirmed: !e.confirmed }]);
                        }}
                      >
                        {e.confirmed ? "Reabrir" : "Confirmar"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {tab === 5 && admin && (
        <>
          <h3>{locked ? "Mes cerrado" : "Cierre del mes"}</h3>
          <p>
            El cierre congela los días registrados y bloquea ajustes de ese mes.
            El tercer cierre bloquea también la meta trimestral. Verifique las
            decisiones de Acompañamiento antes de cerrar.
          </p>
          <div className="gform">
            {observations}
            <button
              disabled={note.trim().length < 3}
              onClick={() => {
                if (confirm("¿Cambiar el cierre de " + m.slice(0, 7) + "?"))
                  void save([{ k: "close", d: m, remove: locked, note }]);
              }}
            >
              {locked ? "Reabrir mes" : "Cerrar mes"}
            </button>
          </div>
          <h3>Últimos 150 cambios del trimestre</h3>
          <div className="gscroll">
            <table>
              <thead>
                <tr>
                  <th>Fecha y autor</th>
                  <th>Alcance</th>
                  <th>Anterior</th>
                  <th>Resultado</th>
                  <th>Motivo</th>
                </tr>
              </thead>
              <tbody>
                {data.history.map((h) => {
                  const e = (h.after_row || h.before_row)!;
                  const display = (v?: Entry) =>
                    !v
                      ? "—"
                      : v.k === "close"
                        ? v.remove
                          ? "Reapertura"
                          : "Cierre"
                        : [
                            v.val,
                            v.amount || "",
                            v.confirmed
                              ? "Confirmado"
                              : v.k === "absence"
                                ? "Provisional"
                                : "",
                          ].join(" ");
                  return (
                    <tr key={h.rev}>
                      <td>
                        {new Date(h.ts).toLocaleString("es-PE", {
                          timeZone: "America/Lima",
                        })}
                        <small>{h.full_name}</small>
                      </td>
                      <td>
                        {fmt(e.d)} · {name(e.subject || "*")} ·{" "}
                        {e.k === "review" ? "Descuento Acomp." : e.module}
                      </td>
                      <td>{display(h.before_row)}</td>
                      <td>{display(h.after_row)}</td>
                      <td>{e.note}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </fieldset>
  );
}
