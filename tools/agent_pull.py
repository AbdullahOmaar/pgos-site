#!/usr/bin/env python3
"""آلية سحب الايجنت — نقطة الدخول الموحدة لأي ايجنت يستلم مسارًا.
الاستخدام:
  python3 tools/agent_pull.py <track>            # حزمة استلام لمسار واحد (Markdown على stdout)
  python3 tools/agent_pull.py <track> --json     # نفس الحزمة JSON
  python3 tools/agent_pull.py --all-packs        # إعادة توليد كل الحزم في ops-system/continuity/packs/
المسارات: os / mister / aiba / nounou / wedora / store / social
الحزمة = الحالة الحية (pgos_track_status) + القرارات الملزمة النشطة (pgos_hq_decisions: عامة + نطاق المسار)
+ صحة المشروع (pgos_project_health) + عدّادات البنود وبنود «شغال دلوقتي» (pgos_issues) — كله من قاعدة اوس بس.
"""
import json, subprocess, sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

REF = "qkwdyqocazwhojpyifbv"
API = Path.home() / "workspace/custom-connectors/custom.supabase/bin/supabase_api.py"
PACKS_DIR = Path.home() / "workspace/ops-system/continuity/packs"
# جسر المسار → مشروع Linear في pgos_projects (بالاسم — الـuuids ثابتة لكن الاسم أوثق للقراءة)
PROJECT_NAME_HINT = {
    "os": "PGOS", "mister": "Teacher App", "aiba": "AI Business Assistant",
    "nounou": "Nounou", "wedora": "Wedora",
}


def query(sql):
    r = subprocess.run([sys.executable, str(API), "query-inline", REF, sql],
                       capture_output=True, text=True, timeout=180)
    txt = r.stdout
    start = txt.find("[")
    if start < 0:
        raise RuntimeError(f"query failed: {txt[:300]} {r.stderr[:200]}")
    return json.loads(txt[start:txt.rfind("]") + 1])


def build_pack(slug):
    rows = query(f"SELECT * FROM pgos_track_status WHERE id='{slug}'")
    if not rows:
        raise SystemExit(f"unknown track: {slug}")
    t = rows[0]
    ref = t.get("project_ref") or ""
    decisions = query(
        "SELECT heading, body, effective_date, decided_by, scope FROM pgos_hq_decisions "
        f"WHERE status='active' AND category <> 'HQ Log' AND (scope IS NULL OR scope='global' OR scope='{ref}' OR scope='{slug}') "
        "ORDER BY CASE WHEN decided_by='owner' THEN 0 WHEN decided_by='manager' THEN 1 ELSE 2 END, effective_date, id")
    health = []
    if ref:
        health = query(
            "SELECT phase_label, phase_pct, health FROM pgos_project_health "
            f"WHERE project_ref='{ref}' AND week_start=(SELECT max(week_start) FROM pgos_project_health WHERE project_ref='{ref}')")
    counts, started = {}, []
    hint = PROJECT_NAME_HINT.get(slug)
    if hint:
        projs = query(f"SELECT id FROM pgos_projects WHERE name LIKE '%{hint}%' LIMIT 1")
        if projs:
            pid = projs[0]["id"]
            for r in query(f"SELECT status_type, count(*) AS n FROM pgos_issues WHERE project_id='{pid}' GROUP BY status_type"):
                counts[r["status_type"]] = r["n"]
            started = query(
                "SELECT identifier, title FROM pgos_issues "
                f"WHERE project_id='{pid}' AND status_type='started' ORDER BY priority_value DESC, updated_at DESC LIMIT 8")
    return {"track": t, "decisions": decisions, "health": health, "issue_counts": counts, "in_progress_items": started}


def render_md(pack):
    t = pack["track"]
    now = datetime.now(ZoneInfo("Africa/Cairo")).strftime("%Y-%m-%d %H:%M EET")
    lines = [
        f"# حزمة استلام — {t['track']}",
        f"_اتسحبت من قاعدة اوس {now} بـtools/agent_pull.py — كمّل من هنا بالظبط._",
        "",
        "## ابدأ من هنا (حالة المسار الحية)",
        f"- آخر منجز: {t.get('last_completed') or '—'}",
        f"- شغال دلوقتي: {t.get('in_progress') or '—'}",
        f"- واقف على: {t.get('blocked_on') or '—'}",
        f"- الخطوة الجاية: {t.get('next_step') or '—'}",
        f"- آخر تحديث: {t.get('updated_at') or '—'} بواسطة {t.get('updated_by') or '—'}",
    ]
    if pack["health"]:
        h = pack["health"][0]
        lines.append(f"- صحة المشروع (آخر أسبوع): {h.get('phase_label') or ''} {h.get('phase_pct') or ''}% — {h.get('health') or ''}")
    if pack["issue_counts"]:
        c = pack["issue_counts"]
        lines.append(f"- بنود القاعدة: منجز {c.get('completed', 0)} · شغال {c.get('started', 0)} · لم يبدأ {c.get('unstarted', 0)} · متراكم {c.get('backlog', 0)} · ملغي {c.get('canceled', 0)}")
    if pack["in_progress_items"]:
        lines += ["", "## بنود شغالة دلوقتي (من القاعدة)"]
        for i in pack["in_progress_items"]:
            lines.append(f"- {i['identifier']}: {i['title']}")
    lines += ["", "## القرارات الملزمة عليك (نشطة — عامة + نطاق مسارك)"]
    for d in pack["decisions"]:
        who = "مالك" if d.get("decided_by") == "owner" else (d.get("decided_by") or "مقر")
        lines.append(f"- **{d['heading']}** [{who} · {d['effective_date']}]: {d['body']}")
    lines += [
        "",
        "## التزامك وانت شغال",
        "- مع كل تسليم أو إقفال: حدّث صف مسارك في pgos_track_status (آخر منجز/شغال/واقف/الجاي) في نفس خطوة تعليق الإقفال — عبر قناة مسؤول اوس.",
        "- أي قرار ملزم جديد (مالك/مدير): صف جديد في pgos_hq_decisions في نفس اليوم.",
        "",
    ]
    return "\n".join(lines)


def main():
    args = sys.argv[1:]
    if "--all-packs" in args:
        slugs = [r["id"] for r in query("SELECT id FROM pgos_track_status ORDER BY id")]
        PACKS_DIR.mkdir(parents=True, exist_ok=True)
        for s in slugs:
            p = PACKS_DIR / f"{s}.md"
            p.write_text(render_md(build_pack(s)), encoding="utf-8")
            print(f"pack: {p} ({p.stat().st_size} bytes)")
        return
    if not args:
        raise SystemExit(__doc__)
    slug = args[0]
    pack = build_pack(slug)
    if "--json" in args:
        print(json.dumps(pack, ensure_ascii=False, indent=1))
    else:
        print(render_md(pack))


if __name__ == "__main__":
    main()
