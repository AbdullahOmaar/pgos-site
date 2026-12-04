import type {
  LiveChecklistItem,
  LiveDecision,
  LiveDevice,
  LiveDeviceAccessLog,
  LiveIntegration,
  LiveIntegrationCheck,
  LiveIssue,
  LiveEnvironment,
  LiveLifecycleState,
  LiveProjectHealth,
  LiveDecisionRegister,
  LiveTrackStatus,
  LiveLifecycleStep,
  LiveNotification,
  LiveNotificationType,
  LiveOrgDepartment,
  LiveOrgEmployee,
  LiveProject,
  LiveRelease,
  LiveSyncRun,
  LiveTestCase,
  LiveTestDefect,
  LiveTestResult,
  LiveTestRun,
  LiveTester,
  LiveTimeEntry,
  LiveWeeklyReport,
  LiveSocialPublication,
  LiveSocialScheduleRow,
  LiveSocialVideo,
  OsDataset,
  SocialDataset,
} from './types'
import type { Department as OfficeDepartment, Employee as OfficeEmployee, OfficeData } from '../../office/types'
import { authHeaders, ensureFreshSession } from './auth'

interface OfficeDepartmentRow {
  id: string
  name: string
  color: string | null
  sort_order: number
}

interface OfficeEmployeeRow {
  id: string
  name: string
  role: string | null
  department_id: string | null
  desk: number | null
  status: OfficeEmployee['status']
  tools: string[] | null
  current_task: string | null
  tasks_open: number | null
  projects: number | null
  rating: number | null
}

/*
 * محوّل القراءة الحية (3A-352 / عقد القراءة READ-CONTRACT §٣) — جاهز ومُختبَر بناءً،
 * لكنه غير مفعّل كمصدر افتراضي: التبديل خطوة منفصلة بتأكيد مسؤول اوس.
 *
 * الإعداد من البيئة فقط (بلا أي عنوان/مفتاح مكتوب في الكود — مشروع اوس هينتقل
 * لحساب Supabase منفصل بقرار المالك 2026-11-24، فالعنوان قيمة بيئة لا ثابت):
 *   VITE_SUPABASE_URL       — عنوان مشروع Supabase الحامل لجداول pgos_
 *   VITE_SUPABASE_ANON_KEY  — مفتاح anon (للتعريف بالعميل + نداءات الدخول فقط)
 * الجلسة: القراءة بتوكن جلسة المالك (G1 — مهاجرة 000006 ربطت RLS بهوية المالك)؛
 * بلا جلسة يرفض PostgREST القراءة ويسقط المزوّد على اللقطة. الواجهة قراءة فقط؛
 * أي كتابة محظورة من المتصفح بنص العقد.
 */

export function liveConfigured(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_ANON_KEY)
}

const SELECTS = {
  projects:
    'id,linear_id,name,summary,url,color,status_name,created_at,updated_at&order=linear_id.asc',
  issues:
    'id,identifier,title,status_name,status_type,priority_value,due_date,url,project_id,assignee_name,labels,started_at,completed_at,archived_at,updated_at&order=updated_at.desc',
  decisions: 'id,heading,body,category,effective_date&order=effective_date.desc',
  releases: 'id,name,project_id,status,released_at,description&order=released_at.desc',
  checklist: 'id,check_number,category,title,how_to_verify,project_statuses&order=check_number.asc',
  sync: 'id,started_at,finished_at,status,issues_count&order=started_at.desc&limit=1',
  orgDepartments: 'id,name,color,description,projects,sort_order&order=sort_order.asc',
  orgEmployees:
    'id,name,initial,color,dept_name,role,status,group_name,project_ref&order=sort_order.asc',
  notificationTypes: 'id,label,description,default_on,active&order=sort_order.asc',
  notificationPrefs: 'device_id,type_id,enabled',
  guardAlertsOpen: 'id,kind,message,status,created_at&status=eq.open&order=created_at.desc',
  // مهاجرة 20261127000007 — جلب متسامح منفصل: فشل أي جدول من دول = null (غير متاح)
  // ولا يُسقط القراءة الحية كلها (أعمدة التصميم المعتمد 3A-426/427).
  appNotifications:
    'id,type_id,title,body,entity_type,entity_id,route,severity,created_at,source&order=created_at.desc&limit=100',
  notificationReads: 'notification_id',
  timeEntries:
    'id,issue_id,actor,started_at,ended_at,duration_minutes,origin,note&order=started_at.desc&limit=500',
  lifecycleSteps: 'step_key,section,title,description,sort_order&order=sort_order.asc',
  lifecycleStates: 'project_ref,project_name,step_key,status,note,updated_at&limit=1000',
  projectHealth: 'project_ref,project_name,week_start,phase_label,phase_pct,phase_pct_week_ago,weekly_delta_pp,dev_rate_pct,completed_week,completed_3d,sprint_done,sprint_total,sprint_pct,health,health_reason,computed_at&order=project_ref.asc',
  decisionRegister: 'id,heading,body,category,effective_date,source,status,scope,decided_by&order=effective_date.asc,id.asc&limit=500',
  trackStatus: 'id,project_ref,track,last_completed,in_progress,blocked_on,next_step,updated_by,updated_at&order=id.asc',
  // سجل الأجهزة + تدقيق الفتح (مهاجرة 20261201000016 — 3A-418): جلب متسامح مثل باقي
  // الجداول الثانوية — فشلهما لا يُسقط القراءة الحية كلها.
  devices:
    'id,public_key,fingerprint,device_name,permission_level,registered_at,last_open_at,revoked,created_at,updated_at&order=registered_at.asc',
  deviceAccessLog: 'id,device_id,opened_at,surface&order=opened_at.desc&limit=100',
  // سجل التكاملات + فحوص الصحة (مهاجرة 20261201000017 — 3A-420): جلب متسامح مثل باقي
  // الجداول الثانوية — فشلهما لا يُسقط القراءة الحية كلها.
  integrations:
    'id,platform,purpose,status,owner,last_check_at,note,config,created_at,updated_at&order=id.asc',
  integrationChecks:
    'id,integration_id,checked_at,status,detail,source&order=checked_at.desc&limit=200',
  // أرشيف التقارير الأسبوعية (مهاجرة 20261201000018 — 3A-421): جلب متسامح مثل باقي
  // الجداول الثانوية — فشله لا يُسقط القراءة الحية كلها (الجدول مش موجود قبل 000018).
  weeklyReports:
    'week_start,payload,summary_text,generated_at,generated_by&order=week_start.desc&limit=52',
  testCases: 'id,project_ref,project_name,module,title,kind,case_state,source,note,sort_order&order=sort_order.asc&limit=2000',
  testRuns: 'id,project_ref,project_name,label,environment,executor,tester_id,run_at,build_ref,note&order=run_at.desc&limit=500',
  testResults: 'run_id,case_id,result,tester_id,evidence_url,note&limit=5000',
  testDefects: 'id,project_ref,project_name,case_id,title,severity,status,source,evidence_url,opened_at,closed_at,note&order=opened_at.desc&limit=1000',
  testers: 'id,display_name,kind,role,active,note&order=display_name.asc&limit=200',
  environments:
    'project_ref,project_name,env_key,env_label,url,hosting,version,last_deploy_at,status,http_code,checked_at,repo_dev,repo_company,account_supabase,account_hosting,account_repo,account_drive,note,sort_order&order=sort_order.asc',
  ledgerSeq: 'seq',
  // المقر الافتراضي (P2-09): طاقم المشهد من جداوله هو — لا يُخلط بسجل التنظيم.
  officeDepartments: 'id,name,color,sort_order&order=sort_order.asc',
  officeEmployees:
    'id,name,role,department_id,desk,status,tools,current_task,tasks_open,projects,rating&order=desk.asc',
} as const

async function getRows<T>(base: string, table: string, select: string): Promise<T[]> {
  // G1: القراءة بتوكن جلسة المالك إن وُجدت؛ بلا جلسة يرسل مفتاح anon فيرفضه RLS بـ401.
  const res = await fetch(`${base}/rest/v1/${table}?select=${select}`, {
    headers: { ...authHeaders(), Accept: 'application/json' },
  })
  if (!res.ok) throw new Error(`PostgREST ${table}: HTTP ${res.status}`)
  return (await res.json()) as T[]
}

/**
 * مسبار وصول خفيف لبوابة الدخول: جلسة صالحة + صف مشروع واحد على الأقل = الجلسة
 * شايفة البيانات (جلسة المالك). بلا جلسة أو جلسة غير مالك (RLS بيرجع فاضي) = false.
 */
export async function probeLiveAccess(): Promise<boolean> {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!base || !key) return false
  try {
    const s = await ensureFreshSession()
    if (!s) return false
    const res = await fetch(`${base}/rest/v1/pgos_projects?select=id&limit=1`, {
      headers: { ...authHeaders(), Accept: 'application/json' },
    })
    if (!res.ok) return false
    const rows = (await res.json()) as unknown[]
    return Array.isArray(rows) && rows.length >= 1
  } catch {
    return false
  }
}

/** يجلب الداتا الحية كاملة كـ OsDataset. بيرمي خطأ صريح عند أي فشل — المتصل يقرر السقوط للقطة. */
export async function fetchLiveDataset(): Promise<OsDataset> {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!base || !key) throw new Error('live-not-configured')
  // G1: جدّد جلسة المالك قبل القراءة؛ الفشل يمسحها ويسقط على مفتاح anon ثم على اللقطة.
  await ensureFreshSession()

  const [projects, issues, decisions, releases, checklist, syncRuns, orgDepartments, orgEmployees, notificationTypes, notificationPrefs, guardAlertsOpen, ledgerRows, officeDepartmentRows, officeEmployeeRows] = await Promise.all([
    getRows<LiveProject>(base, 'pgos_projects', SELECTS.projects),
    getRows<LiveIssue>(base, 'pgos_issues', SELECTS.issues),
    getRows<LiveDecision>(base, 'pgos_hq_decisions', SELECTS.decisions).catch(() => [] as LiveDecision[]),
    getRows<LiveRelease>(base, 'pgos_releases', SELECTS.releases).catch(() => [] as LiveRelease[]),
    getRows<LiveChecklistItem>(base, 'pgos_checklist_items', SELECTS.checklist).catch(
      () => [] as LiveChecklistItem[],
    ),
    getRows<LiveSyncRun>(base, 'pgos_sync_runs', SELECTS.sync).catch(() => [] as LiveSyncRun[]),
    getRows<LiveOrgDepartment>(base, 'pgos_org_departments', SELECTS.orgDepartments).catch(
      () => [] as LiveOrgDepartment[],
    ),
    getRows<LiveOrgEmployee>(base, 'pgos_org_employees', SELECTS.orgEmployees).catch(
      () => [] as LiveOrgEmployee[],
    ),
    getRows<LiveNotificationType>(base, 'pgos_notification_types', SELECTS.notificationTypes).catch(
      () => [] as LiveNotificationType[],
    ),
    getRows<{ device_id: string }>(base, 'pgos_notification_prefs', SELECTS.notificationPrefs).catch(
      () => [] as { device_id: string }[],
    ),
    getRows<{ id: string; kind: string; message: string | null; status: string; created_at: string }>(
      base, 'pgos_guard_alerts', SELECTS.guardAlertsOpen,
    ).catch(() => [] as { id: string; kind: string; message: string | null; status: string; created_at: string }[]),
    getRows<{ seq: number }>(base, 'pgos_ledger', SELECTS.ledgerSeq).catch(
      () => [] as { seq: number }[],
    ),
    getRows<OfficeDepartmentRow>(base, 'pgos_departments', SELECTS.officeDepartments).catch(
      () => [] as OfficeDepartmentRow[],
    ),
    getRows<OfficeEmployeeRow>(base, 'pgos_employees', SELECTS.officeEmployees).catch(
      () => [] as OfficeEmployeeRow[],
    ),
  ])

  // حارس الفراغ (إصلاح عاجل 2026-11-27 — بلاغ المالك «البرنامج فاضي»): جلسة حية
  // صالحة لكنها مش جلسة المالك بترجع 200 + قوائم فاضية من RLS، وفراغ المشاريع
  // والمهام معًا مستحيل في شركة شغالة — فده معناه «الجلسة مش شايفة البيانات»
  // مش «مفيش بيانات»: ارمِ خطأ عشان المزوّد يسقط على لقطة الخزنة (مفتاح الجهاز
  // هو التصديق)، بدل ما الحي الفاضي يكسب ويعرض تطبيق فاضي.
  if (projects.length === 0 && issues.length === 0) throw new Error('live-empty-not-owner')

  // المقر الافتراضي (P2-09): بيانات المشهد من القاعدة — غيابها null فتسقط
  // الصفحة على البذرة كملاذ أخير فقط، لا تُملأ من أي مصدر آخر.
  const office: OfficeData | null =
    officeDepartmentRows.length && officeEmployeeRows.length
      ? {
          departments: officeDepartmentRows.map(
            (d): OfficeDepartment => ({ id: d.id, name: d.name, color: d.color ?? '#64748B' }),
          ),
          employees: officeEmployeeRows.map(
            (e): OfficeEmployee => ({
              id: e.id,
              name: e.name,
              role: e.role ?? '',
              department_id: e.department_id ?? '',
              desk: e.desk ?? 0,
              status: e.status,
              tools: Array.isArray(e.tools) ? e.tools : [],
              ...(e.current_task ? { current_task: e.current_task } : {}),
              ...(e.tasks_open != null ? { tasks_open: e.tasks_open } : {}),
              ...(e.projects != null ? { projects: e.projects } : {}),
              ...(e.rating != null ? { rating: Number(e.rating) } : {}),
            }),
          ),
        }
      : null

  // جداول 20261127000007 بجلب متسامح مستقل (null عند أي فشل — «غير متاح من الحي»)
  const [appNotificationRows, notificationReadRows, timeEntryRows, environmentRows, lifecycleStepRows, lifecycleStateRows, projectHealthRows, decisionRegisterRows, trackStatusRows, testCaseRows, testRunRows, testResultRows, testDefectRows, testerRows, deviceRows, deviceAccessLogRows, integrationRows, integrationCheckRows, weeklyReportRows] = await Promise.all([
    getRows<Omit<LiveNotification, 'read'>>(base, 'pgos_notifications', SELECTS.appNotifications).catch(() => null),
    getRows<{ notification_id: string }>(base, 'pgos_notification_reads', SELECTS.notificationReads).catch(() => null),
    getRows<LiveTimeEntry>(base, 'pgos_time_entries', SELECTS.timeEntries).catch(() => null),
    getRows<LiveEnvironment>(base, 'pgos_environments', SELECTS.environments).catch(() => null),
    getRows<LiveLifecycleStep>(base, 'pgos_lifecycle_steps', SELECTS.lifecycleSteps).catch(() => null),
    getRows<LiveLifecycleState>(base, 'pgos_project_lifecycle', SELECTS.lifecycleStates).catch(() => null),
    getRows<LiveProjectHealth>(base, 'pgos_project_health', SELECTS.projectHealth).catch(() => null),
    getRows<LiveDecisionRegister>(base, 'pgos_hq_decisions', SELECTS.decisionRegister).catch(() => null),
    getRows<LiveTrackStatus>(base, 'pgos_track_status', SELECTS.trackStatus).catch(() => null),
    getRows<LiveTestCase>(base, 'pgos_test_cases', SELECTS.testCases).catch(() => null),
    getRows<LiveTestRun>(base, 'pgos_test_runs', SELECTS.testRuns).catch(() => null),
    getRows<LiveTestResult>(base, 'pgos_test_results', SELECTS.testResults).catch(() => null),
    getRows<LiveTestDefect>(base, 'pgos_defects', SELECTS.testDefects).catch(() => null),
    getRows<LiveTester>(base, 'pgos_testers', SELECTS.testers).catch(() => null),
    getRows<LiveDevice>(base, 'pgos_devices', SELECTS.devices).catch(() => null),
    getRows<LiveDeviceAccessLog>(base, 'pgos_device_access_log', SELECTS.deviceAccessLog).catch(() => null),
    getRows<LiveIntegration>(base, 'pgos_integrations', SELECTS.integrations).catch(() => null),
    getRows<LiveIntegrationCheck>(base, 'pgos_integration_checks', SELECTS.integrationChecks).catch(() => null),
    getRows<LiveWeeklyReport>(base, 'pgos_weekly_reports', SELECTS.weeklyReports).catch(() => null),
  ])
  const readIds = new Set((notificationReadRows ?? []).map((r) => r.notification_id))
  const notifications: LiveNotification[] | null = appNotificationRows
    ? appNotificationRows.map((n) => ({ ...n, read: readIds.has(n.id) }))
    : null
  const timeEntries: LiveTimeEntry[] | null = timeEntryRows

  const lastSync = syncRuns[0] ?? null
  return {
    source: 'live',
    generatedAt: lastSync?.finished_at ?? lastSync?.started_at ?? null,
    projects,
    issues: issues.map((i) => ({ ...i, labels: Array.isArray(i.labels) ? i.labels : [] })),
    decisions,
    releases,
    checklist,
    orgDepartments: orgDepartments.map((x) => ({
      ...x,
      projects: Array.isArray(x.projects) ? x.projects : [],
    })),
    orgEmployees,
    notificationTypes,
    notificationPrefsCount: notificationPrefs.length,
    lastSync,
    // أرقام حقيقية من الحي: تنبيهات الحارس المفتوحة + عدد قيود السجل.
    guardAlerts: guardAlertsOpen.filter((a) => a.status === 'open').length,
    guardAlertList: guardAlertsOpen.map((a) => ({
      id: a.id,
      title: a.message ?? a.kind,
      detail: a.kind,
      status: a.status,
      created_at: a.created_at,
      missing: [],
    })),
    ledgerCount: ledgerRows.length,
    // «غير متاح من الحي» (null لا صفر): المخاطر المفتوحة بلا مصدر حي بعد،
    // والتحقق من سلسلة هاش السجل دالة خط الأنابيب — لا يُعاد تنفيذه هنا.
    openRisks: null,
    ledgerVerified: null,
    office,
    // المواثيق مش في عقد القراءة الحي — «غير متاح من الحي» بصدق (null لا قائمة فاضية)
    projectCharters: null,
    notifications,
    timeEntries,
    environments: environmentRows,
    lifecycle:
      lifecycleStepRows && lifecycleStateRows
        ? { steps: lifecycleStepRows, states: lifecycleStateRows }
        : null,
    projectHealth: projectHealthRows,
    decisionRegister: decisionRegisterRows,
    trackStatus: trackStatusRows,
    testing:
      testCaseRows && testRunRows && testResultRows && testDefectRows
        ? { cases: testCaseRows, runs: testRunRows, results: testResultRows, defects: testDefectRows, testers: testerRows ?? [] }
        : null,
    devices: deviceRows,
    deviceAccessLog: deviceAccessLogRows,
    integrations: integrationRows,
    integrationChecks: integrationCheckRows,
    weeklyReports: weeklyReportRows,
  }
}

/**
 * قسم «السوشيال» (dec-20261205-01): جلب مستقل متسامح لجداول النشر الثلاثة —
 * فشل أي جدول يرجّع قائمة فاضية له بس، والصفحة تعرض حالة «غير متاح» صريحة
 * بدل أي خطأ خام. القراءة بسياسة المالك + الأعضاء (pgos_can_read).
 */
export async function fetchSocialDataset(): Promise<SocialDataset> {
  const base = import.meta.env.VITE_SUPABASE_URL as string | undefined
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
  if (!base || !key) throw new Error('live-not-configured')
  await ensureFreshSession()
  const [videos, schedule, publications] = await Promise.all([
    getRows<LiveSocialVideo>(
      base,
      'pgos_social_videos',
      'id,brand,series,episode_no,title,url,cover_url,cover_status,status,source,received_at&order=brand.asc,series.asc,episode_no.asc',
    ).catch(() => [] as LiveSocialVideo[]),
    getRows<LiveSocialScheduleRow>(
      base,
      'pgos_social_schedule',
      'id,video_id,brand,platform,scheduled_date,slot_no,slot_time,status,caption,series,episode_no&order=scheduled_date.asc,slot_time.asc',
    ).catch(() => [] as LiveSocialScheduleRow[]),
    getRows<LiveSocialPublication>(
      base,
      'pgos_social_publications',
      'id,video_id,brand,platform,post_url,published_at,series,episode_no,caption&order=published_at.desc',
    ).catch(() => [] as LiveSocialPublication[]),
  ])
  return { videos, schedule, publications }
}
