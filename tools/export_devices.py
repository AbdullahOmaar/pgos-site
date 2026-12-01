#!/usr/bin/env python3
"""تصدير الأجهزة المفعّلة من pgos_devices إلى tools/devices.json (3A-418 م3).

الخطوة دي بتربط سجل الأجهزة في القاعدة بخط تشفير اللقطة: `npm run data:encrypt`
بيقرأ tools/devices.json زي ما هو — فالتصدير ده هو اللي بيخلي جهاز متسجل من
الواجهة يتلفّ في اللقطة الجاية، وجهاز ملغي يتشال من اللفّ.

- قراءة فقط (SELECT على pgos_devices حيث revoked = false) — بلا أي كتابة حية.
- متسامح: أي فشل يخلّي devices.json الحالي زي ما هو ويحذّر — لا يقتل البناء أبدًا
  (CI بلا بيانات حقيقية أصلًا؛ الخطوة دي مش في CI — بتتشغل محليًا قبل data:encrypt).
- التشغيل: `npm run devices:sync` (أو python3 tools/export_devices.py).

PGOS_REF من البيئة (الافتراضي teacher-app — المسار ب يعيد التوجيه).
"""
import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "tools", "devices.json")
PGOS_REF = os.environ.get("PGOS_REF", "qkwdyqocazwhojpyifbv")


def main() -> int:
    try:
        sys.path.insert(0, os.path.expanduser(
            "~/workspace/custom-connectors/custom.supabase/bin"))
        from supabase_api import call
        q = (
            "select json_agg(row_to_json(d) order by d.registered_at) as devices from "
            "(select id, public_key as pub, fingerprint as fp from public.pgos_devices "
            "where revoked = false) d"
        )
        rows = call("POST", f"/v1/projects/{PGOS_REF}/database/query", {"query": q})
        devices = rows[0]["devices"] or []
    except Exception as exc:  # مصدر اختياري — لا يقتل البناء أبدًا
        print(f"  تنبيه: تعذّر تصدير الأجهزة من القاعدة ({exc}) — devices.json الحالي زي ما هو")
        return 0
    # تحقق شكلي قبل الكتابة: كل جهاز لازم id + pub (مفتاح عمومي base64url).
    for d in devices:
        if not isinstance(d, dict) or not d.get("id") or not d.get("pub"):
            print("  تنبيه: صف جهاز ناقص id/pub — devices.json الحالي زي ما هو")
            return 0
    with open(OUT, "w", encoding="utf-8") as fh:
        json.dump(devices, fh, ensure_ascii=False, indent=1)
        fh.write("\n")
    print(f"  أجهزة مفعّلة من القاعدة: {len(devices)} → tools/devices.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
