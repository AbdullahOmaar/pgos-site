#!/usr/bin/env python3
"""فحص صحة التكاملات الدوري (3A-420 — ك3 — MVP — قرار مدير #301).

يقرأ صفوف pgos_integrations، يفحص كل وصلة حرجة بنقطة فحص عامة (بلا توكنات —
التوكنات في الخزنة بس وأبدًا هنا)، ويكتب النتيجة في pgos_integration_checks
+ يحدّث status/last_check_at في السجل. قناة الكتابة: Management API SQL
(نفس قناة المزامنة/فحص البيئات).

قواعد ملزمة (الخطة §2/§6):
- حالة المنصة المحظورة تُسجَّل كحالة ('blocked') مش كعطل — الفحص لا يحتاج
  توكنًا لتأكيد حظر موثق أصلًا (مثال: Vercel 402 لحد 27 ديسمبر).
- تعذّر الوصول من بيئة الفحص نفسها (بروكسي/مهلة) = 'unknown' بتفصيلة صريحة —
  مش حكمًا على المنصة.
- واتساب بلا نقطة فحص عامة — 'unknown' بتفصيلة «القناة يدوية».

الاستخدام:
  python3 tools/integration_check.py [--dry-run] [--only <id>]
  PGOS_REF=<ref> للكتابة على مشروع غير الافتراضي (teacher-app).
  PGOS_SUPABASE_URLS=<url1,url2> لنقاط فحص Supabase (افتراضي: بلا فحص).
"""

import json
import os
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.expanduser(
    "~/workspace/custom-connectors/custom.supabase/bin"))
from supabase_api import call  # noqa: E402

REF = os.environ.get("PGOS_REF", "qkwdyqocazwhojpyifbv")
SOURCE = "integration_check.py"
UA = {"User-Agent": "pgos-integration-check/1.0"}


def sqlq(text):
    """تهريب نص لقيمة SQL مفردة — التفاصيل نص حر من الردود."""
    return "'" + str(text).replace("'", "''") + "'"


def http_get(url, timeout=20):
    req = urllib.request.Request(url, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status, res.read(65536).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        try:
            return e.code, e.read(65536).decode("utf-8", "replace")
        except Exception:
            return e.code, ""
    except Exception:
        return None, ""


def http_post_json(url, payload, timeout=20):
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url, data=data, headers={**UA, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as res:
            return res.status, res.read(65536).decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        try:
            return e.code, e.read(65536).decode("utf-8", "replace")
        except Exception:
            return e.code, ""
    except Exception:
        return None, ""


def probe(row):
    """يرجع (status, detail) لوصلة واحدة — بلا أي توكن."""
    iid = row["id"]
    config = row.get("config") or {}
    if isinstance(config, str):
        try:
            config = json.loads(config)
        except Exception:
            config = {}
    if iid == "vercel":
        # حظر موثق من المنصة — حالة مش عطل، وبلا حاجة لنداء.
        reason = config.get("blocked_reason") or "DEPLOYMENT_DISABLED 402"
        until = config.get("blocked_until") or "2026-12-27"
        return "blocked", f"{reason} — الحظر يترفع {until}"
    if iid == "whatsapp":
        return "unknown", "لا نقطة فحص عامة — القناة يدوية عبر المدير"
    if iid == "slack":
        code, _ = http_get("https://slack.com/api/api.test")
        if code == 200:
            return "ok", "api.test 200"
        if code is None:
            return "unknown", "تعذّر الوصول من بيئة الفحص (مهلة/شبكة) — مش حكم على المنصة"
        return "down", f"api.test رد {code}"
    if iid == "github":
        code, _ = http_get("https://api.github.com/rate_limit")
        if code == 200:
            return "ok", "rate_limit 200"
        if code == 403:
            return "degraded", "rate_limit 403 — معدل النداءات بلا توكن"
        if code is None:
            return "unknown", "تعذّر الوصول من بيئة الفحص (مهلة/شبكة) — مش حكم على المنصة"
        return "down", f"rate_limit رد {code}"
    if iid == "cloudflare":
        code, _ = http_get("https://api.cloudflare.com/client/v4/ips")
        if code == 200:
            return "ok", "client/v4/ips 200"
        if code is None:
            return "unknown", "تعذّر الوصول من بيئة الفحص (مهلة/شبكة) — مش حكم على المنصة"
        return "down", f"client/v4/ips رد {code}"
    if iid == "linear":
        code, _ = http_post_json(
            "https://api.linear.app/graphql", {"query": "{ viewer { id } }"})
        if code == 401:
            return "ok", "النقطة بترد (401 بلا توكن = متاحة)"
        if code == 200:
            return "ok", "graphql 200"
        if code is None:
            return "unknown", "تعذّر الوصول من بيئة الفحص (مهلة/شبكة) — مش حكم على المنصة"
        return "down", f"graphql رد {code}"
    if iid == "supabase":
        urls = [u.strip() for u in os.environ.get("PGOS_SUPABASE_URLS", "").split(",") if u.strip()]
        if not urls:
            return "unknown", "نقطة الفحص مش مهيأة في بيئة التشغيل (PGOS_SUPABASE_URLS)"
        bad = []
        for u in urls:
            code, _ = http_get(u.rstrip("/") + "/auth/v1/health")
            if code != 200:
                bad.append(f"{u} -> {code}")
        if not bad:
            return "ok", f"auth/v1/health 200 على {len(urls)} مشروع"
        return "down", "; ".join(bad)
    return "unknown", "لا نقطة فحص معرّفة لهذه الوصلة"


def main():
    dry = "--dry-run" in sys.argv
    only = None
    if "--only" in sys.argv:
        only = sys.argv[sys.argv.index("--only") + 1]
    rows = call("POST", f"/v1/projects/{REF}/database/query", {"query":
        "select id, platform, status, config from public.pgos_integrations order by id"})
    if only:
        rows = [r for r in rows if r["id"] == only]
        if not rows:
            print(f"no integration with id={only}")
            return 2
    for r in rows:
        status, detail = probe(r)
        if dry:
            print(f"  [dry-run] {r['id']}: {status} — {detail}")
            continue
        call("POST", f"/v1/projects/{REF}/database/query", {"query":
            "insert into public.pgos_integration_checks "
            "(integration_id, status, detail, source) values "
            f"({sqlq(r['id'])}, {sqlq(status)}, {sqlq(detail)}, {sqlq(SOURCE)})"})
        call("POST", f"/v1/projects/{REF}/database/query", {"query":
            "update public.pgos_integrations set "
            f"status = {sqlq(status)}, last_check_at = now(), updated_at = now() "
            f"where id = {sqlq(r['id'])}"})
        print(f"  {r['id']}: {status} — {detail}")
    print(f"INTEGRATION CHECK DONE: {len(rows)} integrations checked"
          + (" (dry-run)" if dry else ""))
    return 0


if __name__ == "__main__":
    sys.exit(main())
