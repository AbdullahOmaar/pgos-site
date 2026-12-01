// إثبات round-trip لصيغة الخزنة — مكيّف من pgos-app/scripts/vault-test.mjs.
// الفحوص الإلزامية:
//   1) تشفير بجهاز مسجل ← فك ناجح وبايتات مطابقة (round-trip كامل).
//   2) جهاز غير مسجل يُرفض (NO_WRAP).
//   3) عبث ببايت واحد في الحمولة يُرفض (AES-GCM).
//   4) نفس الفحوص على ملف البيانات الحقيقي public/data/site-data.json إن وُجد.
// التشغيل: npm run vault:test
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  generateDeviceKeyPair,
  devicePublicInfo,
  wrapSnapshot,
  unwrapSnapshot,
} from "./vault.mjs";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let failures = 0;
const check = (name, ok, extra = "") => {
  console.log(`${ok ? "✓" : "✗"} ${name}${extra ? " — " + extra : ""}`);
  if (!ok) failures++;
};

async function runSuite(label, sample) {
  const deviceA = await generateDeviceKeyPair(true);
  const infoA = await devicePublicInfo(deviceA.publicKey);
  const bundle = await wrapSnapshot(sample, [
    { id: "test-device", pub: infoA.pub, fp: infoA.fp },
  ]);

  // 1) round-trip
  let rtOk = false;
  try {
    const out = await unwrapSnapshot(bundle, deviceA);
    rtOk = Buffer.from(out).equals(Buffer.from(sample));
  } catch {
    rtOk = false;
  }
  check(`[${label}] round-trip مطابق للبايتات`, rtOk, `fp ${infoA.fp}`);

  // 2) جهاز غير مسجل
  const deviceB = await generateDeviceKeyPair(true);
  let noWrapCode = null;
  try {
    await unwrapSnapshot(bundle, deviceB);
  } catch (e) {
    noWrapCode = e.code;
  }
  check(`[${label}] جهاز غير مسجل مرفوض`, noWrapCode === "NO_WRAP", `code=${noWrapCode}`);

  // 3) عبث ببايت في الحمولة
  const tampered = JSON.parse(JSON.stringify(bundle));
  const ct = tampered.payload.ct;
  tampered.payload.ct = (ct[0] === "A" ? "B" : "A") + ct.slice(1);
  let tamperCode = null;
  try {
    await unwrapSnapshot(tampered, deviceA);
  } catch (e) {
    tamperCode = e.code;
  }
  check(`[${label}] حمولة معبوت بها مرفوضة`, tamperCode !== null, `code=${tamperCode}`);
}

const sample = new TextEncoder().encode(
  JSON.stringify({ hello: "PGOS — توتو", n: 42, nested: { ok: true } })
);
await runSuite("عينة", sample);

const realPath = path.join(ROOT, "public/data/site-data.json");
if (existsSync(realPath)) {
  await runSuite("site-data.json الحقيقي", new Uint8Array(readFileSync(realPath)));
} else {
  console.log("• تخطّي Suite الملف الحقيقي — public/data/site-data.json غير موجود (شغّل npm run data).");
}

// ---------- 3A-418 (MVP): أجهزة متعددة + إلغاء ----------
// 5) لفّ لجهازين ← كلاهما يفك نفس البايتات.
// 6) إعادة لفّ بلا الجهاز الملغي ← الملغي NO_WRAP والباقي يفك عادي.
// 7) بصمة اللفّة مطابقة لبصمة المفتاح العمومي للجهاز.
async function runMultiDeviceSuite(label, sampleBytes) {
  const deviceA = await generateDeviceKeyPair(true);
  const infoA = await devicePublicInfo(deviceA.publicKey);
  const deviceB = await generateDeviceKeyPair(true);
  const infoB = await devicePublicInfo(deviceB.publicKey);
  const bundle = await wrapSnapshot(sampleBytes, [
    { id: "device-a", pub: infoA.pub, fp: infoA.fp },
    { id: "device-b", pub: infoB.pub, fp: infoB.fp },
  ]);

  // 5) كل جهاز يفك نفس البايتات
  let bothOk = false;
  try {
    const outA = await unwrapSnapshot(bundle, deviceA);
    const outB = await unwrapSnapshot(bundle, deviceB);
    bothOk =
      Buffer.from(outA).equals(Buffer.from(sampleBytes)) &&
      Buffer.from(outB).equals(Buffer.from(sampleBytes));
  } catch {
    bothOk = false;
  }
  check(`[${label}] جهازان يفكان نفس البايتات`, bothOk, `wraps=${bundle.wraps.length}`);

  // 7) بصمة كل لفّة مطابقة لبصمة جهازها
  const fpsOk =
    bundle.wraps.find((w) => w.device === "device-a")?.fp === infoA.fp &&
    bundle.wraps.find((w) => w.device === "device-b")?.fp === infoB.fp;
  check(`[${label}] بصمة اللفّة مطابقة لبصمة الجهاز`, fpsOk === true);

  // 6) إعادة لفّ بلا الجهاز الملغي (محاكاة إلغاء + بناء لقطة جديد)
  const rewrapped = await wrapSnapshot(sampleBytes, [
    { id: "device-a", pub: infoA.pub, fp: infoA.fp },
  ]);
  let revokedCode = null;
  try {
    await unwrapSnapshot(rewrapped, deviceB);
  } catch (e) {
    revokedCode = e.code;
  }
  check(`[${label}] الجهاز الملغي مرفوض بعد إعادة اللفّ`, revokedCode === "NO_WRAP", `code=${revokedCode}`);
  let survivorOk = false;
  try {
    const out = await unwrapSnapshot(rewrapped, deviceA);
    survivorOk = Buffer.from(out).equals(Buffer.from(sampleBytes));
  } catch {
    survivorOk = false;
  }
  check(`[${label}] الجهاز الباقي يفك بعد إعادة اللفّ`, survivorOk);
}
await runMultiDeviceSuite("أجهزة متعددة", sample);

if (failures === 0) {
  console.log("VAULT TEST: PASS");
} else {
  console.error(`VAULT TEST: FAIL (${failures})`);
  process.exit(1);
}
