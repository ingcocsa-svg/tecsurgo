export const reasons = [
  "Vacaciones",
  "Descanso",
  "Feriado",
  "Falta",
  "Descanso médico",
  "Subsidio",
  "Compensación conforme",
  "Compensación con formato pendiente",
  "Licencia con goce",
  "Licencia sindical",
  "Licencia por onomástico",
  "Licencia por fallecimiento",
  "Licencia por paternidad",
];
export const modules = ["tareo", "salida", "acompanamiento"];
export const labels = ["Tareo", "Salidas", "Acompañamiento"];
export type Entry = {
  k: string;
  d: string;
  subject: string;
  module: string;
  val: string;
  amount: number;
  note: string;
  confirmed: boolean;
  remove?: boolean;
};
export type Person = {
  id: string;
  name: string;
  dep: string;
  sec: string;
  code?: string;
};
export type Data = {
  rev: number;
  people: Person[];
  closed: string[];
  entries: Entry[];
  days: string[][][];
  history: {
    rev: number;
    ts: string;
    full_name: string;
    before_row?: Entry;
    after_row?: Entry;
  }[];
};
export const iso = (d: Date) => d.toISOString().slice(0, 10);
export function quarter(m: string) {
  const month = Number(m.slice(5, 7)) - 1;
  return [0, 1, 2].map((i) =>
    iso(new Date(Date.UTC(+m.slice(0, 4), month - (month % 3) + i, 1))),
  );
}
export function dates(m: string) {
  const start = new Date(m.slice(0, 7) + "-01");
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const result: string[] = [];
  while (start < end) {
    result.push(iso(start));
    start.setUTCDate(start.getUTCDate() + 1);
  }
  return result;
}
// Gregorian Easter (Meeus/Jones/Butcher)
function easter(y: number) {
  const a = y % 19,
    b = Math.floor(y / 100),
    c = y % 100,
    h =
      (19 * a +
        b -
        Math.floor(b / 4) -
        Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) +
        15) %
      30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const n = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}
export function holiday(d: string) {
  const offset = (easter(+d.slice(0, 4)) - Date.parse(d)) / 86400000;
  return (
    offset === 2 ||
    offset === 3 ||
    "01-01 05-01 06-07 06-29 07-23 07-28 07-29 08-06 08-30 10-08 11-01 12-08 12-09 12-25"
      .split(" ")
      .includes(d.slice(5))
  );
}
export function working(d: string, entries: Entry[]) {
  const override = entries.find((e) => e.k === "calendar" && e.d === d);
  return override
    ? override.val === "Laborable"
    : ![0, 6].includes(new Date(d).getUTCDay()) && !holiday(d);
}
function baseGoal(n: number, r?: Entry) {
  switch (r?.val) {
    case "Porcentaje":
      return Math.round((n * r.amount) / 100);
    case "Cantidad fija":
      return r.amount;
    case "Reducción fija":
      return Math.max(0, n - r.amount);
    case "Exoneración":
      return 0;
    default:
      return n;
  }
}
export function progressPercent(sent:number, goal:number) {
  return goal ? Math.min(120, Math.round(sent * 100 / goal)) : 0;
}
export function calculate(data: Data, m: string, today: string) {
  const months = quarter(m),
    idx = months.indexOf(m);
  const work = months.map((month) =>
    dates(month).filter((d) => working(d, data.entries)),
  );
  const days = data.days.flat();
  const nonWorking = new Set(months.flatMap((month,j)=>dates(month).filter(d=>!work[j].includes(d))));
  return data.people.map((p) => {
    const entries = data.entries.filter((e) => e.subject === p.id);
    const absent = new Set(
      entries.filter((e) => e.k === "absence").map((e) => e.d),
    );
    const valid = work.map((ds) => ds.filter((d) => !absent.has(d)));
    const review = entries.find((e) => e.k === "review");
    const metrics = modules.map((mod, i) => {
      const quarterly = i === 2;
      const rules = data.entries.filter(
        (e) =>
          e.k === "rule" &&
          e.module === mod &&
          e.d === (quarterly ? months[0] : m),
      );
      const rule = [p.id, p.sec, p.dep, "*"]
        .map((s) => rules.find((e) => e.subject === s))
        .find(Boolean);
      const base = baseGoal(quarterly ? 12 : work[idx].length, rule);
      const ratio = (j: number) =>
        work[j].length ? valid[j].length / work[j].length : 0;
      const suggest = Math.round(
        (base * months.reduce((v, _, j) => v + 1 - ratio(j), 0)) / 3,
      );
      const goal = quarterly
        ? Math.max(0, base - (review?.amount || 0))
        : Math.min(valid[idx].length, Math.round(base * ratio(idx)));
      const eligible = quarterly ? valid.flat() : valid[idx];
      const actual = days.filter(
        ([owner, kind, d]) =>
          owner === p.id && kind === mod && d <= today &&
          (quarterly || d.slice(0,7) === m.slice(0,7)) &&
          (nonWorking.has(d) || !absent.has(d)),
      );
      const sent = new Set(actual.map((r) => r[2])).size;
      const approved = new Set(
        actual.filter((r) => r[3] === "aprobado").map((r) => r[2]),
      ).size;
      const elapsed = eligible.filter((d) => d <= today).length;
      const due = eligible.length
        ? Math.floor((goal * elapsed) / eligible.length)
        : 0;
      return { base, goal, sent, approved, due, suggest, rule };
    });
    return {
      p,
      metrics,
      review,
      absences: work[idx].length - valid[idx].length,
      quarterDays: work.flat().length - valid.flat().length,
    };
  });
}
