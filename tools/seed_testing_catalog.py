#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
الباذر الموحّد لكتالوجات وحدة الاختبار — أي مشروع، صيغة واحدة.
بأمر مالك 2026-11-28 (توسيع وحدة الاختبار لكل المشاريع كنظام واحد — مسؤول اوس صاحب النظام).

الاستعمال: python3 tools/seed_testing_catalog.py tools/catalogs/<project>.json [...]
الصيغة: docs/TESTING-CATALOG-FORMAT.md — بيتحقق منها قبل ما يلمس القاعدة:
معرفات <PRJ>-T-<MODULE>-<serial>، مفردات kind/case_state/result/severity/status،
منفّذون مسجلون في pgos_testers، وسلامة إشارات النتائج والعيوب.
الناتج: SQL في tools/seed_out/<ref>-catalog.sql + تطبيق عبر Management API + قراءة راجعة حية.
قابل لإعادة التشغيل (ON CONFLICT DO UPDATE).
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.expanduser(
    "~/workspace/custom-connectors/custom.supabase/bin"))
from supabase_api import call  # noqa: E402

REF = "qkwdyqocazwhojpyifbv"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "seed_out")
os.makedirs(OUT, exist_ok=True)

KINDS = {"automated", "automated_local", "manual", "governance"}
STATES = {"written", "gap"}
RESULTS = {"pass", "fail", "blocked", "partial", "skipped"}
SEVERITIES = {"critical", "high", "medium", "low"}
DSTATUSES = {"open", "fixed", "retested", "accepted_risk"}
CASE_ID = re.compile(r"^(OS|NN|AB|WD|ST)-T-[A-Z0-9]+-\d+$")
RUN_ID = re.compile(r"^(OS|NN|AB|WD|ST)-RUN-.+$")
DEF_ID = re.compile(r"^(OS|NN|AB|WD|ST)-D\d+$")


def q(sql):
    return call("POST", f"/v1/projects/{REF}/database/query", {"query": sql})


def esc(s):
    if s is None:
        return "NULL"
    return "'" + str(s).replace("'", "''") + "'"


def fail(msg):
    print("REJECTED:", msg)
    sys.exit(1)


def load_testers():
    rows = q("select id from public.pgos_testers")
    return {r["id"] for r in rows}


def validate(cat, testers):
    ref = cat.get("project_ref")
    name = cat.get("project_name")
    if not ref or not name:
        fail("project_ref/project_name missing")
    cases = cat.get("cases", [])
    runs = cat.get("runs", [])
    defects = cat.get("defects", [])
    cids = set()
    for c in cases:
        cid = c.get("id", "")
        if not CASE_ID.match(cid):
            fail(f"case id off-pattern: {cid}")
        if cid in cids:
            fail(f"duplicate case id: {cid}")
        cids.add(cid)
        if c.get("kind") not in KINDS:
            fail(f"{cid}: kind off-vocab: {c.get('kind')}")
        if c.get("case_state") not in STATES:
            fail(f"{cid}: case_state off-vocab: {c.get('case_state')}")
        if not c.get("module") or not c.get("title") or not c.get("source"):
            fail(f"{cid}: module/title/source are mandatory")
    rids = set()
    for r in runs:
        rid = r.get("id", "")
        if not RUN_ID.match(rid):
            fail(f"run id off-pattern: {rid}")
        if rid in rids:
            fail(f"duplicate run id: {rid}")
        rids.add(rid)
        tid = r.get("tester_id")
        if tid and tid not in testers:
            fail(f"{rid}: tester not registered: {tid}")
        for res in r.get("results", []):
            if res.get("case_id") not in cids:
                fail(f"{rid}: result for unknown case {res.get('case_id')}")
            if res.get("result") not in RESULTS:
                fail(f"{rid}: result off-vocab: {res.get('result')}")
            rtid = res.get("tester_id", tid)
            if rtid and rtid not in testers:
                fail(f"{rid}: result tester not registered: {rtid}")
    for d in defects:
        did = d.get("id", "")
        if not DEF_ID.match(did):
            fail(f"defect id off-pattern: {did}")
        if d.get("severity") not in SEVERITIES:
            fail(f"{did}: severity off-vocab")
        if d.get("status") not in DSTATUSES:
            fail(f"{did}: status off-vocab")
        if d.get("case_id") and d["case_id"] not in cids:
            fail(f"{did}: linked case unknown: {d['case_id']}")
    return ref, name, cases, runs, defects


def emit(cat):
    ref, name, cases, runs, defects = cat["_v"]
    sql = []
    for i, c in enumerate(cases):
        so = c.get("sort_order", 100 * (i + 1))
        sql.append(
            "insert into public.pgos_test_cases (id, project_ref, project_name, module, title, kind, case_state, source, note, sort_order) values "
            f"({esc(c['id'])}, {esc(ref)}, {esc(name)}, {esc(c['module'])}, {esc(c['title'])}, {esc(c['kind'])}, {esc(c['case_state'])}, {esc(c['source'])}, {esc(c.get('note'))}, {so}) "
            "on conflict (id) do update set module=excluded.module, title=excluded.title, kind=excluded.kind, case_state=excluded.case_state, source=excluded.source, note=excluded.note, sort_order=excluded.sort_order, updated_at=now();")
    for r in runs:
        sql.append(
            "insert into public.pgos_test_runs (id, project_ref, project_name, label, environment, executor, tester_id, run_at, build_ref, note) values "
            f"({esc(r['id'])}, {esc(ref)}, {esc(name)}, {esc(r['label'])}, {esc(r.get('environment'))}, {esc(r.get('executor'))}, {esc(r.get('tester_id'))}, {esc(str(r['run_at'])[:10] + 'T00:00:00+02:00')}, {esc(r.get('build_ref'))}, {esc(r.get('note'))}) "
            "on conflict (id) do update set label=excluded.label, environment=excluded.environment, executor=excluded.executor, tester_id=excluded.tester_id, run_at=excluded.run_at, build_ref=excluded.build_ref, note=excluded.note, updated_at=now();")
    for r in runs:
        for res in r.get("results", []):
            sql.append(
                "insert into public.pgos_test_results (run_id, case_id, result, tester_id, evidence_url, note) values "
                f"({esc(r['id'])}, {esc(res['case_id'])}, {esc(res['result'])}, {esc(res.get('tester_id', r.get('tester_id')))}, {esc(res.get('evidence_url'))}, {esc(res.get('note'))}) "
                "on conflict (run_id, case_id) do update set result=excluded.result, tester_id=excluded.tester_id, evidence_url=excluded.evidence_url, note=excluded.note;")
    for d in defects:
        sql.append(
            "insert into public.pgos_defects (id, project_ref, project_name, case_id, title, severity, status, source, evidence_url, opened_at, closed_at, note) values "
            f"({esc(d['id'])}, {esc(ref)}, {esc(name)}, {esc(d.get('case_id'))}, {esc(d['title'])}, {esc(d['severity'])}, {esc(d['status'])}, {esc(d.get('source'))}, {esc(d.get('evidence_url'))}, {esc(d.get('opened_at'))}, {esc(d.get('closed_at'))}, {esc(d.get('note'))}) "
            "on conflict (id) do update set case_id=excluded.case_id, title=excluded.title, severity=excluded.severity, status=excluded.status, source=excluded.source, note=excluded.note, closed_at=excluded.closed_at, updated_at=now();")
    return sql


def apply(sql, ref):
    path = os.path.join(OUT, f"{ref}-catalog.sql")
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(sql) + "\n")
    for i in range(0, len(sql), 100):
        q("\n".join(sql[i:i + 100]))
    print(f"applied {len(sql)} statements ({path})")


def readback(ref):
    rows = q(
        "select "
        "(select count(*) from public.pgos_test_cases where project_ref='" + ref + "') as cases, "
        "(select count(*) from public.pgos_test_cases where project_ref='" + ref + "' and case_state='written') as written, "
        "(select count(*) from public.pgos_test_cases where project_ref='" + ref + "' and case_state='gap') as gaps, "
        "(select count(*) from public.pgos_test_runs where project_ref='" + ref + "') as runs, "
        "(select count(*) from public.pgos_test_results r join public.pgos_test_runs u on u.id=r.run_id where u.project_ref='" + ref + "') as results, "
        "(select count(*) from public.pgos_defects where project_ref='" + ref + "') as defects")
    return rows[0]


def main():
    if len(sys.argv) < 2:
        fail("usage: seed_testing_catalog.py <catalog.json> [...]")
    testers = load_testers()
    print("registered testers:", ", ".join(sorted(testers)))
    for path in sys.argv[1:]:
        cat = json.load(open(path, encoding="utf-8"))
        cat["_v"] = validate(cat, testers)
        sql = emit(cat)
        apply(sql, cat["project_ref"])
        rb = readback(cat["project_ref"])
        print(f"{cat['project_ref']} live: {rb}")


if __name__ == "__main__":
    main()
