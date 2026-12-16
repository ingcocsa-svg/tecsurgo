import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import test from "node:test";
test("Metas: cierre, permisos, confirmación, duplicados y versiones", async () => {
  const db = new PGlite();
  const id = (i) => "00000000-0000-0000-0000-00000000000" + i;
  try {
    await db.exec(
      `create role anon;create role authenticated;create schema auth;create schema tareo360_team;
create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
create table profiles(id uuid,role text,active boolean default true,approval_status text default 'approved',department_id uuid,section_id uuid,full_name text);
create table personnel_directory(personnel_code text,auth_user_id uuid);
create table departments(id uuid);create table organizational_sections(id uuid);
create function tareo360_team.can_access_record(uuid,uuid,date,boolean) returns boolean language sql as $$select auth.uid()='${id(1)}' or (auth.uid()='${id(3)}' and $1='${id(2)}')$$;
insert into profiles(id,role) values('${id(1)}','admin'),('${id(2)}','supervisor'),('${id(3)}','jefe'),('${id(4)}','supervisor');
create table work_records(owner_id uuid,kind text,work_date date,jornada_date date,status text default 'enviado');
insert into work_records select '${id(2)}','acompanamiento','2025-01-02' from generate_series(1,2);
begin;` +
        readFileSync("supabase/migrations/20261216195500_goals.sql", "utf8") +
        "commit;set role authenticated;",
    );
    const login = (i) => db.exec("set test.uid='" + id(i) + "'");
    const read = async () =>
      (await db.query("select read_goals360('2025-01-01') x")).rows[0].x;
    let rev = 0;
    const write = async (x, r = rev) => {
      await db.query("select write_goals360($1,$2)", [r, JSON.stringify([x])]);
      rev++;
    };
    const a = { k: "absence", subject: id(2), d: "2025-01-03", val: "Falta" };
    await login(3);
    assert.equal((await read()).people.length, 1);
    await assert.rejects(write({ ...a, subject: id(4) }), /ámbito/);
    await assert.rejects(write({ ...a, confirmed: true }), /permitido/);
    await write(a);
    await login(2);
    await assert.rejects(write(a), /denegado/);
    assert.equal((await read()).entries[0].val, "Ausencia");
    await login(1);
    assert.equal((await read()).days.flat().length, 1);
    await assert.rejects(write(a, 0), /recientes/);
    let close = { k: "close", d: "2025-01-01", note: "prueba" };
    await assert.rejects(write(close), /confirmar/);
    await write({ ...a, confirmed: true });
    await login(3);
    await assert.rejects(write(a), /confirmada/);
    await login(1);
    await write({
      k: "rule",
      d: close.d,
      module: "salida",
      val: "Porcentaje",
      amount: 75,
    });
    await write(close);
    assert.equal((await read()).closed.length, 1);
    await login(4);
    assert.equal((await read()).days.flat().length, 0);
    await login(1);
    await assert.rejects(write(a), /cerrado/);
    await write({ ...close, remove: true });
    await db.exec("reset role");
    let add =
      "insert into work_records(owner_id,kind,work_date) values('" +
      id(2) +
      "','acompanamiento','2025-01-02')";
    await assert.rejects(db.exec(add), /Ya existe/);
    await db.exec("delete from work_records;" + add);
    await assert.rejects(db.exec(add), /Ya existe/);
  } finally {
    await db.close();
  }
});
