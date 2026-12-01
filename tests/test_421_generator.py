#!/usr/bin/env python3
"""اختبار منطق مولّد التقرير الأسبوعي (3A-421 — ت2) ببيانات وهمية — بلا قاعدة حية.
التشغيل: python3 tests/test_421_generator.py — الخرج المتوقع: كل الأسطر PASS و0 FAIL.
"""
import sys
from datetime import date, timedelta
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "tools"))
from generate_weekly_report import build_payload  # noqa: E402

WEEK = date(2026, 11, 30)  # إثنين
WEEK_END = WEEK + timedelta(days=7)
FAILS = []


def check(name, cond):
    print(f"{'PASS' if cond else 'FAIL'} — {name}")
    if not cond:
        FAILS.append(name)


TRACKS = [
    {"id": "os", "project_ref": "P-3A-4", "track": "اوس",
     "last_completed": "خطة 421 جاهزة", "in_progress": "بناء 420",
     "blocked_on": "اعتماد المدير", "next_step": "دمج 420",
     "updated_by": "os-owner", "updated_at": "2026-12-01T14:33:22+00:00"},
    {"id": "mister", "project_ref": "P-3A-5", "track": "مستر",
     "last_completed": "دمج #202", "in_progress": "بنود المالك 1-22",
     "blocked_on": "", "next_step": "PR #203",
     "updated_by": "mister", "updated_at": "2026-11-20T10:00:00+00:00"},  # ساكت من قبل الأسبوع
    {"id": "aiba", "project_ref": "P-3A-6", "track": "حسو",
     "last_completed": "بذر C1", "in_progress": "موجة C دفعة 2",
     "blocked_on": "—", "next_step": "إعادة النافذة",
     "updated_by": "aiba", "updated_at": None},  # بلا updated_at أصلًا
]
DECISIONS = [
    {"heading": "قرار أسبوعي", "decided_by": "owner", "effective_date": "2026-12-01", "scope": "global"},
    {"heading": "قرار قديم", "decided_by": "manager", "effective_date": "2026-11-15", "scope": "global"},
]
HEALTH = [
    {"project_ref": "P-3A-4", "project_name": "اوس", "week_start": "2026-11-23",
     "phase_label": "Phase 2", "phase_pct": 50, "phase_pct_week_ago": 45,
     "weekly_delta_pp": 5, "dev_rate_pct": 80, "completed_week": 3, "completed_3d": 1,
     "sprint_done": 2, "sprint_total": 3, "sprint_pct": 66.7, "health": "GREEN"},
    {"project_ref": "P-3A-5", "project_name": "مستر", "week_start": "2026-11-23",
     "phase_label": "Phase 2", "phase_pct": 98, "phase_pct_week_ago": 97,
     "weekly_delta_pp": 1, "dev_rate_pct": 90, "completed_week": 5, "completed_3d": 2,
     "sprint_done": 4, "sprint_total": 4, "sprint_pct": 100, "health": "GREEN"},
]
LIFECYCLE = [
    {"project_ref": "P-3A-4", "done_n": 13, "total_n": 27},
    {"project_ref": "P-3A-5", "done_n": 11, "total_n": 27},
]

# --- أول تقرير (بلا سابق) ---
p1 = build_payload(WEEK, WEEK_END, TRACKS, DECISIONS, HEALTH, LIFECYCLE, None)
check("first_report=true بلا سابق", p1["first_report"] is True)
check("المسار المحدّث خلال الأسبوع مش stale", p1["achievements"][0]["stale"] is False)
check("المسار الساكت من 20 نوفمبر stale=true", p1["achievements"][1]["stale"] is True)
check("المسار بلا updated_at stale=true", p1["achievements"][2]["stale"] is True)
check("lifecycle_done_prev=None في أول تقرير", p1["phase_movement"][0]["lifecycle_done_prev"] is None)
check("lifecycle_done_delta=None في أول تقرير", p1["phase_movement"][0]["lifecycle_done_delta"] is None)
check("قرار الأسبوع بس اللي في decisions_week", len(p1["decisions_week"]) == 1
      and p1["decisions_week"][0]["heading"] == "قرار أسبوعي")
check("واقف على المالك = مسار واحد بس (blocked_on الحقيقي)", len(p1["waiting_on_owner"]) == 1
      and p1["waiting_on_owner"][0]["track"] == "اوس")
check("«—» والفاضي مش في قايمة المالك", all(w["track"] != "مستر" for w in p1["waiting_on_owner"]))
check("sprint_summary مجمّع صح (6/7)", p1["sprint_summary"] == {"done": 6, "total": 7, "pct": 85.7})
check("weekly_delta_pp من جدول الصحة (5)", p1["phase_movement"][0]["weekly_delta_pp"] == 5)

# --- تقرير تاني (فيه سابق — دلتا دورة الحياة) ---
prev = {"week_start": "2026-11-23", "payload": {"phase_movement": [
    {"project_ref": "P-3A-4", "lifecycle_done_now": 12},
    {"project_ref": "P-3A-5", "lifecycle_done_now": 11},
]}}
p2 = build_payload(WEEK + timedelta(days=7), WEEK_END + timedelta(days=7),
                   TRACKS, DECISIONS, HEALTH, LIFECYCLE, prev)
check("first_report=false مع سابق", p2["first_report"] is False)
check("دلتا دورة الحياة اوس = +1", p2["phase_movement"][0]["lifecycle_done_delta"] == 1)
check("دلتا دورة الحياة مستر = 0", p2["phase_movement"][1]["lifecycle_done_delta"] == 0)

print(f"\n{'ALL PASS' if not FAILS else f'{len(FAILS)} FAIL: {FAILS}'}")
sys.exit(1 if FAILS else 0)
