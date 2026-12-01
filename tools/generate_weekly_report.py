#!/usr/bin/env python3
"""مولّد التقرير الأسبوعي (3A-421 — MVP — قرار مدير #303):
يسحب من قاعدة اوس الحية (pgos_track_status + pgos_hq_decisions +
pgos_project_health + pgos_project_lifecycle) ويكتب صفًا واحدًا لكل أسبوع في
pgos_weekly_reports — idempotent: إعادة توليد نفس الأسبوع بتحدّث الصف مش بتكرره.

قواعد ملزمة (من خطة التنفيذ):
- مسار ساكت (updated_at قبل بداية الأسبوع) يتعلم «بلا تحديث هذا الأسبوع» صراحةً —
  التقرير ما يكذبش بالإغفال.
- أول أسبوع بلا تقرير سابق: first_report=true والصفحة تعرض حالة «أول تقرير» المصممة.
- خنقة 544/Timeout: إعادة 3 مرات (backoff ‏5ث/20ث — نفس نمط المزامنة)؛ الفشل
  يتسجل ويُبلَّغ — أبدًا ما يتولّد تقرير ناقص بصمت.
- لا كتابة عميل مباشرة: الكتابة عبر SQL ‏Management API (نفس نمط المزامنة)؛
  الواجهة قراءة فقط.

التشغيل:
  python3 tools/generate_weekly_report.py [--week YYYY-MM-DD] [--dry-run] [--ref REF]
  --week: إثنين الأسبوع المطلوب (الافتراضي: إثنين الأسبوع الحالي Africa/Cairo)
  --dry-run: يطبع الحمولة بلا كتابة
  --ref: مرجع مشروع Supabase (الافتراضي teacher-app — قاعدة اوس الحية؛ يتحدث عند
         إعادة توجيه المسار B، نفس نمط generate_briefing.py)
النسخة المحلية من الحمولة تُحفظ في ~/workspace/ops-system/weekly-reports/<week>.json
(سجل أدلة — مش مصدر العرض؛ العرض من القاعدة).
"""
import argparse
import json
import subprocess
import sys
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

REF_DEFAULT = "qkwdyqocazwhojpyifbv"  # teacher-app — قاعدة اوس الحية (تتحدث عند إعادة توجيه المسار B)
API = Path.home() / "workspace/custom-connectors/custom.supabase/bin/supabase_api.py"
OUT_DIR = Path.home() / "workspace/ops-system/weekly-reports"
CAIRO = ZoneInfo("Africa/Cairo")
MAX_ATTEMPTS = 3
BACKOFFS = [5, 20]  # ثوانٍ بين المحاولات — نفس نمط حلقة المزامنة


def monday_of(d: date) -> date:
    return d - timedelta(days=d.weekday())


def run_api(args, timeout=180):
    """تشغيل supabase_api.py مع إعادة 3 مرات على الفشل العابر (544/Timeout)."""
    last_err = ""
    for attempt in range(1, MAX_ATTEMPTS + 1):
        r = subprocess.run([sys.executable, str(API)] + args,
                           capture_output=True, text=True, timeout=timeout)
        out = (r.stdout or "") + (r.stderr or "")
        if r.returncode == 0 and "[" in out:
            return out
        last_err = out[:500]
        if attempt < MAX_ATTEMPTS:
            time.sleep(BACKOFFS[attempt - 1])
    raise RuntimeError(f"supabase_api failed after {MAX_ATTEMPTS} attempts: {last_err}")


def query(ref, sql):
    out = run_api(["query-inline", ref, sql])
    start = out.find("[")
    end = out.rfind("]")
    if start < 0 or end < 0:
        raise RuntimeError(f"query returned no JSON: {out[:300]}")
    return json.loads(out[start:end + 1])


def esc_json(value) -> str:
    """JSON literal آمن داخل SQL (تضاعيف علامة الاقتباس المفردة)."""
    return json.dumps(value, ensure_ascii=False).replace("'", "''")


def build_payload(week_start, week_end, tracks, decisions, health, lifecycle, prev):
    """بناء الحمولة من الصفوف المسحوبة + التقرير السابق (أو None = أول تقرير).
    منفصلة عن main() عشان تُختبر بلا قاعدة حية (tests/test_421_generator.py).
    القاعدة الملزمة: مسار بلا تحديث خلال الأسبوع (updated_at < week_start) يتعلم
    stale=true — «بلا تحديث هذا الأسبوع» — والتقرير ما يكذبش بالإغفال.
    """
    prev_done = {}
    if prev:
        for row in (prev.get("payload") or {}).get("phase_movement", []):
            prev_done[row["project_ref"]] = row.get("lifecycle_done_now")
    first_report = prev is None

    achievements = []
    for t in tracks:
        upd = t.get("updated_at")
        stale = True
        if upd:
            try:
                upd_date = datetime.fromisoformat(upd.replace("Z", "+00:00")).astimezone(CAIRO).date()
                stale = upd_date < week_start
            except ValueError:
                stale = True
        achievements.append({
            "track": t.get("track"),
            "project_ref": t.get("project_ref"),
            "last_completed": t.get("last_completed"),
            "in_progress": t.get("in_progress"),
            "blocked_on": t.get("blocked_on"),
            "next_step": t.get("next_step"),
            "updated_at": upd,
            "stale": stale,  # «بلا تحديث هذا الأسبوع» — يُعرض صراحةً في الصفحة
        })

    lc = {r["project_ref"]: r for r in lifecycle}
    phase_movement = []
    for h in health:
        ref_ = h["project_ref"]
        done_now = int(lc.get(ref_, {}).get("done_n") or 0)
        done_prev = prev_done.get(ref_)
        phase_movement.append({
            "project_ref": ref_,
            "project_name": h.get("project_name"),
            "phase_label": h.get("phase_label"),
            "phase_pct": float(h["phase_pct"]) if h.get("phase_pct") is not None else None,
            "phase_pct_week_ago": float(h["phase_pct_week_ago"]) if h.get("phase_pct_week_ago") is not None else None,
            "weekly_delta_pp": float(h["weekly_delta_pp"]) if h.get("weekly_delta_pp") is not None else None,
            "dev_rate_pct": float(h["dev_rate_pct"]) if h.get("dev_rate_pct") is not None else None,
            "completed_week": int(h.get("completed_week") or 0),
            "sprint_done": h.get("sprint_done"),
            "sprint_total": h.get("sprint_total"),
            "sprint_pct": float(h["sprint_pct"]) if h.get("sprint_pct") is not None else None,
            "health": h.get("health"),
            "lifecycle_done_now": done_now,
            "lifecycle_done_prev": done_prev,
            "lifecycle_done_delta": (done_now - done_prev) if done_prev is not None else None,
        })

    decisions_week = [
        {"heading": d.get("heading"), "decided_by": d.get("decided_by"),
         "effective_date": d.get("effective_date"), "scope": d.get("scope")}
        for d in decisions
        if d.get("effective_date") and week_start.isoformat() <= d["effective_date"] < week_end.isoformat()
    ]
    waiting_on_owner = [
        {"track": t.get("track"), "blocked_on": (t.get("blocked_on") or "").strip()}
        for t in tracks
        if (t.get("blocked_on") or "").strip() not in ("", "—")
    ]
    sprint_done = sum(int(h.get("sprint_done") or 0) for h in health)
    sprint_total = sum(int(h.get("sprint_total") or 0) for h in health)

    return {
        "week_start": week_start.isoformat(),
        "week_end": (week_end - timedelta(days=1)).isoformat(),
        "generated_at": datetime.now(CAIRO).isoformat(),
        "generated_by": "generate_weekly_report.py",
        "first_report": first_report,
        "achievements": achievements,
        "phase_movement": phase_movement,
        "decisions_week": decisions_week,
        "waiting_on_owner": waiting_on_owner,
        "sprint_summary": {
            "done": sprint_done,
            "total": sprint_total,
            "pct": round(100 * sprint_done / sprint_total, 1) if sprint_total else None,
        },
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--week", default=None, help="إثنين الأسبوع YYYY-MM-DD (الافتراضي: الحالي)")
    ap.add_argument("--dry-run", action="store_true", help="اطبع الحمولة بلا كتابة")
    ap.add_argument("--ref", default=REF_DEFAULT)
    args = ap.parse_args()

    today = datetime.now(CAIRO).date()
    week_start = date.fromisoformat(args.week) if args.week else monday_of(today)
    if week_start.weekday() != 0:
        raise SystemExit(f"--week لازم يكون إثنين: {week_start} يوم {week_start.strftime('%A')}")
    week_end = week_start + timedelta(days=7)
    ref = args.ref

    # --- 1) السحب (كل استعلام بيعيد 3 مرات جوه run_api) ---
    tracks = query(ref,
        "SELECT id, project_ref, track, last_completed, in_progress, blocked_on, "
        "next_step, updated_by, updated_at FROM pgos_track_status ORDER BY id")
    decisions = query(ref,
        "SELECT id, heading, body, category, effective_date, source, decided_by, scope "
        "FROM pgos_hq_decisions WHERE status='active' ORDER BY effective_date, id")
    health = query(ref,
        "SELECT project_ref, project_name, week_start, phase_label, phase_pct, "
        "phase_pct_week_ago, weekly_delta_pp, dev_rate_pct, completed_week, completed_3d, "
        "sprint_done, sprint_total, sprint_pct, health, health_reason "
        "FROM pgos_project_health "
        "WHERE week_start = (SELECT max(week_start) FROM pgos_project_health) "
        "ORDER BY project_ref")
    lifecycle = query(ref,
        "SELECT project_ref, count(*) FILTER (WHERE status='done') AS done_n, "
        "count(*) AS total_n FROM pgos_project_lifecycle GROUP BY project_ref ORDER BY project_ref")
    # التقرير السابق (لدلتا دورة الحياة): الجدول مش موجود قبل تطبيق 000018 — فشل
    # الاستعلام هنا = أول تقرير، مش خطأ (يُعامل كـ first_report).
    prev = None
    try:
        rows = query(ref,
            "SELECT week_start, payload FROM pgos_weekly_reports "
            f"WHERE week_start < '{week_start.isoformat()}' "
            "ORDER BY week_start DESC LIMIT 1")
        prev = rows[0] if rows else None
    except Exception as e:
        print(f"note: no previous report readable ({e}) — first report", file=sys.stderr)

    # --- 2) البناء (منطق مفصول في build_payload — يُختبر بلا قاعدة حية) ---
    payload = build_payload(week_start, week_end, tracks, decisions, health, lifecycle, prev)
    first_report = payload["first_report"]
    achievements = payload["achievements"]
    phase_movement = payload["phase_movement"]

    # --- 3) النسخة المحلية (سجل أدلة) ---
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    local_path = OUT_DIR / f"{week_start.isoformat()}.json"
    local_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    if args.dry_run:
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        print(f"dry-run: no write — local copy at {local_path}", file=sys.stderr)
        return 0

    # --- 4) الكتابة idempotent (نفس الأسبوع = تحديث الصف، مش تكرار) ---
    sql = (
        "INSERT INTO public.pgos_weekly_reports (week_start, payload, generated_by) "
        f"VALUES ('{week_start.isoformat()}', '{esc_json(payload)}'::jsonb, "
        "'generate_weekly_report.py') "
        "ON CONFLICT (week_start) DO UPDATE SET payload = EXCLUDED.payload, "
        "generated_at = now(), generated_by = EXCLUDED.generated_by, updated_at = now() "
        "RETURNING week_start;"
    )
    sql_file = OUT_DIR / f"{week_start.isoformat()}.sql"
    sql_file.write_text(sql, encoding="utf-8")
    out = run_api(["query", ref, str(sql_file)])
    print(f"weekly report written: week {week_start} "
          f"({len(achievements)} tracks, {len(phase_movement)} projects, "
          f"first_report={first_report}) — local copy {local_path}")
    print(out.strip()[:300])
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
