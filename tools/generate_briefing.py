#!/usr/bin/env python3
"""مولّد إحاطة الايجنت — يقرا من قاعدة اوس بس (pgos_hq_decisions + pgos_track_status + pgos_project_health)
ويولّد briefing.md: قواعد المالك الأساسية + القرارات النشطة + حالة كل مشروع/مسار + اللي مستني مين.
أي ايجنت جديد يقرا الملف ده فيكمل من نفس النقطة. التشغيل:
  python3 tools/generate_briefing.py [out_path]
الافتراضي: ~/workspace/ops-system/continuity/briefing.md
"""
import json, subprocess, sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

REF = "qkwdyqocazwhojpyifbv"  # teacher-app — قاعدة اوس الحية (تتحدث عند إعادة توجيه المسار B)
API = Path.home() / "workspace/custom-connectors/custom.supabase/bin/supabase_api.py"
OUT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.home() / "workspace/ops-system/continuity/briefing.md"


def query(sql):
    r = subprocess.run([sys.executable, str(API), "query-inline", REF, sql],
                       capture_output=True, text=True, timeout=180)
    txt = r.stdout
    start = txt.find("[")
    if start < 0:
        raise RuntimeError(f"query failed: {txt[:300]} {r.stderr[:200]}")
    return json.loads(txt[start:txt.rfind("]") + 1])


def main():
    decisions = query(
        "SELECT id, heading, body, category, effective_date, source, decided_by, scope "
        "FROM pgos_hq_decisions WHERE status='active' ORDER BY effective_date, id")
    tracks = query(
        "SELECT id, project_ref, track, last_completed, in_progress, blocked_on, next_step, updated_by "
        "FROM pgos_track_status ORDER BY id")
    health = query(
        "SELECT project_ref, project_name, phase_label, phase_pct, health FROM pgos_project_health "
        "WHERE week_start = (SELECT max(week_start) FROM pgos_project_health) ORDER BY project_ref")

    now = datetime.now(ZoneInfo("Africa/Cairo")).strftime("%Y-%m-%d %H:%M EET")
    lines = [
        "# إحاطة ايجنت — اوس (نظام الاستمرارية)",
        f"_اتولدت من قاعدة اوس {now} — المصدر: pgos_hq_decisions + pgos_track_status + pgos_project_health. أي ايجنت يستلم يبدأ من هنا._",
        "",
        "## ١) قواعد المالك الأساسية (قرارات مالك نشطة — نطاق عام)",
    ]
    for d in decisions:
        if d.get("decided_by") == "owner" and (d.get("scope") in (None, "global")):
            lines.append(f"- **{d['heading']}** ({d['effective_date']}): {d['body']}")
    lines += ["", "## ٢) قرارات نشطة تانية (مدير + نطاقات مشاريع)"]
    for d in decisions:
        if not (d.get("decided_by") == "owner" and (d.get("scope") in (None, "global"))):
            who = d.get("decided_by") or "hq"
            scope = d.get("scope") or "—"
            lines.append(f"- **{d['heading']}** [{who} · {scope} · {d['effective_date']}]: {d['body']}")
    lines += ["", "## ٣) حالة المشاريع والمسارات"]
    hp = {h["project_ref"]: h for h in health}
    for t in tracks:
        h = hp.get(t.get("project_ref") or "", {})
        pct = f" — {h['phase_label']} {h['phase_pct']}%" if h else ""
        lines.append(f"### {t['track']}{pct}")
        lines.append(f"- آخر منجز: {t.get('last_completed') or '—'}")
        lines.append(f"- شغال دلوقتي: {t.get('in_progress') or '—'}")
        lines.append(f"- واقف على: {t.get('blocked_on') or '—'}")
        lines.append(f"- الخطوة الجاية: {t.get('next_step') or '—'}")
    lines += ["", "## ٤) اللي مستني مين"]
    waiting = [t for t in tracks if (t.get("blocked_on") or "").strip() not in ("", "—")]
    if waiting:
        for t in waiting:
            lines.append(f"- **{t['track']}** واقف على: {t['blocked_on']}")
    else:
        lines.append("- مفيش حاجة واقفة على حد دلوقتي.")
    lines.append("")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("\n".join(lines), encoding="utf-8")
    print(f"briefing written: {OUT} ({OUT.stat().st_size} bytes, {len(decisions)} decisions, {len(tracks)} tracks)")


if __name__ == "__main__":
    main()
