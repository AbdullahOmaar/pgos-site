/* أنواع عقد القراءة الحي — مصدرها docs/READ-CONTRACT.md §4 و docs/DB-DESIGN-RFC-2026-11-23.md
   الواجهة الجديدة (3A-352) تستهلك هذه الأنواع فقط؛ أي مصدر بيانات لازم يطابقها. */

import type { OfficeData } from '../../office/types'

export type IssueStatusType = 'completed' | 'started' | 'unstarted' | 'backlog' | 'canceled' | string

export interface LiveProject {
  id: string
  linear_id: string | null
  name: string
  summary: string | null
  url: string | null
  color: string | null
  status_name: string | null
  created_at: string
  updated_at: string
}

export interface LiveIssue {
  id: string
  identifier: string
  title: string
  status_name: string
  status_type: IssueStatusType
  priority_value: number
  due_date: string | null
  url: string | null
  project_id: string | null
  assignee_name: string | null
  labels: string[]
  started_at: string | null
  completed_at: string | null
  archived_at: string | null
  updated_at: string
  estimate_hours?: number | null
}

export interface LiveDecision {
  id: string
  heading: string
  body: string
  category: string | null
  effective_date: string | null
}

export interface LiveRelease {
  id: string
  name: string
  project_id: string | null
  status: string
  released_at: string | null
  description: string | null
}

export interface LiveSyncRun {
  id: string
  started_at: string
  finished_at: string | null
  status: string
  issues_count: number | null
}

export type ChecklistStatus = 'done' | 'partial' | 'not_started' | 'na' | 'not_evaluated' | string

export interface LiveChecklistItem {
  id: number
  check_number: number
  category: string
  title: string
  how_to_verify: string | null
  project_statuses: Record<string, { status: string; evidence?: string }>
}

/* جداول M2 (مهاجرة 000004) — تنظيم الشركة الحقيقي، منفصل تمامًا عن طاقم المكتب الافتراضي */
export interface LiveOrgDepartment {
  id: string
  name: string
  color: string | null
  description: string | null
  projects: string[]
  sort_order: number
}

export interface LiveOrgEmployee {
  id: string
  name: string
  initial: string | null
  color: string | null
  dept_name: string | null
  role: string | null
  status: string | null
  group_name: string | null
  project_ref: string | null
}

export interface LiveNotificationType {
  id: string
  label: string
  description: string | null
  default_on: boolean
  active: boolean
}

/* سجل الأجهزة (مهاجرة 20261201000016 — 3A-418): null = غير متاح من هذا المصدر
   (اللقطة لا تحملها؛ أو فشل جلبها الحي منفصلًا). permission_level تُخزَّن بس
   في MVP (m5 مؤجلة بقرار مدير #274) — كل الأجهزة 'full' والإنفاذ في دفعة لاحقة. */
export interface LiveDevice {
  id: string
  public_key: string
  fingerprint: string | null
  device_name: string | null
  permission_level: string
  registered_at: string | null
  last_open_at: string | null
  revoked: boolean
  created_at: string
  updated_at: string
}

export interface LiveDeviceAccessLog {
  id: string
  device_id: string
  opened_at: string
  surface: string | null
}

/* سجل التكاملات الخارجية (مهاجرة 20261201000017 — 3A-420 MVP):
   null = غير متاح من هذا المصدر (اللقطة لا تحملها). الحالة لغة موحدة:
   ok = شغالة · degraded = شغالة جزئيًا · blocked = محظورة من المنصة (حالة مش عطل)
   · down = واقعة · unknown = لسه ما اتفحصتش. ك4 (خط أنابيب التنبيهات) + ك5
   (خطة البدائل) مؤجلان بقرار مدير #301 — السجل والفحص بس في MVP. */
export type IntegrationStatus = 'ok' | 'degraded' | 'blocked' | 'down' | 'unknown'

export interface LiveIntegration {
  id: string
  platform: string
  purpose: string | null
  status: IntegrationStatus
  owner: string | null
  last_check_at: string | null
  note: string | null
  config: Record<string, unknown>
  created_at: string
  updated_at: string
}

export interface LiveIntegrationCheck {
  id: string
  integration_id: string
  checked_at: string
  status: IntegrationStatus
  detail: string | null
  source: string | null
}

/* تنبيه حارس — اللقطة: من guard.alerts (entry/title/missing/ts)؛ الحي: صف pgos_guard_alerts */
export interface LiveGuardAlert {
  id: string
  title: string
  detail: string | null
  status: string
  created_at: string
  missing: string[]
}

export type DataSourceKind = 'live' | 'snapshot' | 'unavailable'

export interface OsDataset {
  source: DataSourceKind
  generatedAt: string | null
  projects: LiveProject[]
  issues: LiveIssue[]
  decisions: LiveDecision[]
  releases: LiveRelease[]
  checklist: LiveChecklistItem[]
  orgDepartments: LiveOrgDepartment[]
  orgEmployees: LiveOrgEmployee[]
  notificationTypes: LiveNotificationType[]
  notificationPrefsCount: number
  lastSync: LiveSyncRun | null
  /* null = «غير متاح من الحي» — لازم الواجهة تميّزه عن الصفر الفعلي، مش تعرضه صفر.
     - openRisks: جدول pgos_records بلا حالة مخاطر (المخاطر في اللقطة منسّقة يدويًا) → null على الحي لحد نمذجتها.
     - ledgerVerified: التحقق من سلسلة الهاش دالة خط الأنابيب القانونية؛ المحوّل ما يعيدش تنفيذها → null.
     - ledgerCount / guardAlerts: أرقام حقيقية من الحي (عدد صفوف السجل / تنبيهات status=open). */
  openRisks: number | null
  ledgerCount: number | null
  ledgerVerified: boolean | null
  guardAlerts: number | null
  guardAlertList: LiveGuardAlert[]
  /* بيانات المقر الافتراضي (P2-09) من جداول pgos_departments/pgos_employees —
     null = غير متاحة من هذا المصدر، فتسقط صفحة المقر على البذرة كملاذ أخير. */
  office: OfficeData | null
  /* سجلات مواثيق المشاريع (records.projects) لصفحة «المشاريع ومواثيقها» (P2-19):
     من اللقطة بس — عقد القراءة الحي مفيهوش جداول مواثيق، فالحي = null («غير متاح
     من الحي») واللقطة = القائمة (ممكن تكون فاضية). الدمج مع المشاريع بالمطابقة
     (رابط Linear الكانوني أو الاسم) بيتم في الصفحة، والسجل اللي ملوش مقابل
     بيظهر لوحده بصدق — مفيش اختراع مطابقات. */
  projectCharters: Record<string, unknown>[] | null
  /* جداول مهاجرة 20261127000007 (حية 2026-11-27): إشعارات التطبيق وقيود الزمن.
     null = غير متاحة من هذا المصدر (اللقطة لا تحملها؛ أو فشل جلبها الحي منفصلًا —
     الجلب متسامح: فشل الجدولين دول لا يُسقط القراءة الحية كلها).
     read في الإشعار = له قيد في pgos_notification_reads على أي جهاز للمالك. */
  notifications: LiveNotification[] | null
  timeEntries: LiveTimeEntry[] | null
  /* سجل البيئات (مهاجرة 20261128000008): null = غير متاح من هذا المصدر.
     الحالة من فحص فعلي كل ٣٠ دقيقة (tools/env_check.py) — checked_at كما هو. */
  environments: LiveEnvironment[] | null
  /* دورة حياة المشروع (مهاجرة 20261128000010): null = غير متاح من هذا المصدر */
  lifecycle: { steps: LiveLifecycleStep[]; states: LiveLifecycleState[] } | null
  /* مؤشرات الصحة الأسبوعية (مهاجرة 20261128000011): null = غير متاح من هذا المصدر.
     dev_rate_pct = بنود المرحلة الحالية المكتملة في آخر 7 أيام ÷ إجمالي بنود المرحلة. */
  projectHealth: LiveProjectHealth[] | null
  /* نظام الاستمرارية (مهاجرة 20261130000015): سجل القرارات الملزمة + حالة المسارات.
     null = غير متاح من هذا المصدر. صفحة «الإحاطة» بتقرا دول + آلية سحب الايجنت
     (tools/agent_pull.py) بتقرا نفس الجدولين — مصدر واحد، طريقين. */
  decisionRegister: LiveDecisionRegister[] | null
  trackStatus: LiveTrackStatus[] | null
  /* وحدة الاختبار (مهاجرة 20261128000012): null = غير متاح من هذا المصدر.
     سجل منظّم: كيسز (بمعرّفات ثابتة ومصدر في مرجع الاختبار) + تشغيلات + نتيجة كل
     كيس في كل تشغيلة + عيوب مرتبطة بالكيسز. خطوة دورة الحياة testing_registry
     تتغذى من الجداول دي آليًا (tools/testing_feed.py) لا يدويًا. */
  testing: {
    cases: LiveTestCase[]
    runs: LiveTestRun[]
    results: LiveTestResult[]
    defects: LiveTestDefect[]
    testers: LiveTester[]
  } | null
/* سجل الأجهزة + سجل تدقيق الفتح (مهاجرة 20261201000016 — 3A-418):
     null = غير متاح من هذا المصدر (اللقطة لا تحملها). */
  devices: LiveDevice[] | null
  deviceAccessLog: LiveDeviceAccessLog[] | null
  /* سجل التكاملات الخارجية + سجل فحوص الصحة (مهاجرة 20261201000017 — 3A-420):
     null = غير متاح من هذا المصدر (اللقطة لا تحملها). */
  integrations: LiveIntegration[] | null
  integrationChecks: LiveIntegrationCheck[] | null
  /* أرشيف التقارير الأسبوعية (مهاجرة 20261201000018 — 3A-421):
     null = غير متاح من هذا المصدر (اللقطة لا تحملها). */
  weeklyReports: LiveWeeklyReport[] | null
}

export interface WeeklyReportAchievement {
  track: string | null
  project_ref: string | null
  last_completed: string | null
  in_progress: string | null
  blocked_on: string | null
  next_step: string | null
  updated_at: string | null
  stale: boolean
}

export interface WeeklyReportPhaseMovement {
  project_ref: string
  project_name: string | null
  phase_label: string | null
  phase_pct: number | null
  phase_pct_week_ago: number | null
  weekly_delta_pp: number | null
  dev_rate_pct: number | null
  completed_week: number
  sprint_done: number | null
  sprint_total: number | null
  sprint_pct: number | null
  health: string | null
  lifecycle_done_now: number
  lifecycle_done_prev: number | null
  lifecycle_done_delta: number | null
}

export interface WeeklyReportPayload {
  week_start: string
  week_end: string
  generated_at: string
  generated_by: string
  first_report: boolean
  achievements: WeeklyReportAchievement[]
  phase_movement: WeeklyReportPhaseMovement[]
  decisions_week: { heading: string | null; decided_by: string | null; effective_date: string | null; scope: string | null }[]
  waiting_on_owner: { track: string | null; blocked_on: string }[]
  sprint_summary: { done: number; total: number; pct: number | null }
}

export interface LiveWeeklyReport {
  week_start: string
  payload: WeeklyReportPayload
  summary_text: string | null
  generated_at: string
  generated_by: string
}

/* قسم «السوشيال» — نظام الجدولة الرسمي (قرار dec-20261205-01):
   جداول pgos_social_videos / pgos_social_schedule / pgos_social_publications. */
export interface LiveSocialVideo {
  id: string
  brand: string
  series: string
  episode_no: number
  title: string
  url: string | null
  cover_url: string | null
  cover_status: string
  status: string
  source: string | null
  received_at: string
}

export interface LiveSocialScheduleRow {
  id: string
  video_id: string | null
  brand: string
  platform: string
  scheduled_date: string
  slot_no: number | null
  slot_time: string
  status: string
  caption: string | null
  series: string | null
  episode_no: number | null
}

export interface LiveSocialPublication {
  id: string
  video_id: string | null
  brand: string
  platform: string
  post_url: string | null
  published_at: string
  series: string | null
  episode_no: number | null
  caption: string | null
}

export interface SocialDataset {
  videos: LiveSocialVideo[]
  schedule: LiveSocialScheduleRow[]
  publications: LiveSocialPublication[]
}

export interface LiveDecisionRegister {
  id: string
  heading: string
  body: string
  category: string | null
  effective_date: string
  source: string | null
  status: string
  scope: string | null
  decided_by: string | null
}

export interface LiveTrackStatus {
  id: string
  project_ref: string | null
  track: string
  last_completed: string | null
  in_progress: string | null
  blocked_on: string | null
  next_step: string | null
  updated_by: string | null
  updated_at: string
}

export interface LiveTester {
  id: string
  display_name: string
  kind: string
  role: string
  active: boolean
  note: string | null
}

export interface LiveTestCase {
  id: string
  project_ref: string
  project_name: string
  module: string
  title: string
  kind: string
  case_state: string
  source: string
  note: string | null
  sort_order: number
}

export interface LiveTestRun {
  id: string
  project_ref: string
  project_name: string
  label: string
  environment: string
  executor: string
  tester_id: string | null
  run_at: string
  build_ref: string | null
  note: string | null
}

export interface LiveTestResult {
  run_id: string
  case_id: string
  result: string
  tester_id: string | null
  evidence_url: string | null
  note: string | null
}

export interface LiveTestDefect {
  id: string
  project_ref: string
  project_name: string
  case_id: string | null
  title: string
  severity: string
  status: string
  source: string
  evidence_url: string | null
  opened_at: string
  closed_at: string | null
  note: string | null
}

export interface LiveProjectHealth {
  project_ref: string
  project_name: string
  week_start: string
  phase_label: string | null
  phase_pct: number | null
  phase_pct_week_ago: number | null
  weekly_delta_pp: number | null
  dev_rate_pct: number | null
  completed_week: number
  completed_3d: number
  sprint_done: number | null
  sprint_total: number | null
  sprint_pct: number | null
  health: string
  health_reason: string
  computed_at: string
}

export interface LiveLifecycleStep {
  step_key: string
  section: string
  title: string
  description: string | null
  sort_order: number
}

export interface LiveLifecycleState {
  project_ref: string
  project_name: string
  step_key: string
  status: string
  note: string | null
  updated_at: string
}

export interface LiveEnvironment {
  project_ref: string
  project_name: string
  env_key: string
  env_label: string
  url: string | null
  hosting: string | null
  version: string | null
  last_deploy_at: string | null
  status: string
  http_code: number | null
  checked_at: string | null
  repo_dev: string | null
  repo_company: string | null
  account_supabase: string | null
  account_hosting: string | null
  account_repo: string | null
  account_drive: string | null
  note: string | null
  sort_order?: number
}

export interface LiveNotification {
  id: string
  type_id: string | null
  title: string
  body: string | null
  entity_type: string | null
  entity_id: string | null
  route: string | null
  severity: string | null
  created_at: string
  source: string | null
  read: boolean
}

export interface LiveTimeEntry {
  id: string
  issue_id: string
  actor: string | null
  started_at: string
  ended_at: string | null
  duration_minutes: number | null
  origin: string | null
  note: string | null
}
