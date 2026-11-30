import type { OfficeData } from './types'

/*
 * بيانات أولية (seed) للمقر الافتراضي — الفريق الحقيقي من سجل التنظيم
 * (pgos_org_*) بصيغة المشهد، مرآة لجداول pgos_departments / pgos_employees.
 * قرار المالك 2026-11-30: المكتب يعرض الفريق الحقيقي — لا طاقم خيالي.
 * عند ربط الداتابيز الحية تُستبدل دي بسجلات القاعدة من غير تغيير في العرض.
 */
export const officeSeed: OfficeData = {
  departments: [
    { id: 'dept-ops', name: 'العمليات والإدارة', color: '#06B6D4' },
    { id: 'dept-product', name: 'تطوير المنتجات', color: '#4F46E5' },
    { id: 'dept-qa', name: 'الجودة والمراجعة', color: '#F59E0B' },
    { id: 'dept-rnd', name: 'الاستكشاف والأفكار', color: '#10B981' },
    { id: 'dept-marketing', name: 'التسويق والسوشيال', color: '#EC4899' },
  ],
  employees: [
    // العمليات والإدارة
    { id: 'owner', name: 'body', role: 'المالك وصاحب القرار', department_id: 'dept-ops', desk: 1, status: 'working', tools: ['Slack', 'WhatsApp'], current_task: 'قيادة الشركة والقرارات', tasks_open: 0, projects: 6 },
    { id: 'manager', name: 'المدير', role: 'غرفة العمليات', department_id: 'dept-ops', desk: 2, status: 'working', tools: ['Slack', 'Linear'], current_task: 'تنسيق المسارات والمتابعة', tasks_open: 0, projects: 6 },
    { id: 'guard', name: 'الحارس', role: 'حارس الاستمرارية', department_id: 'dept-ops', desk: 3, status: 'working', tools: ['Slack'], current_task: 'فحص الاستمرارية كل ١٥ دقيقة', tasks_open: 0, projects: 1 },
    // تطوير المنتجات
    { id: 'mizo', name: 'ميزو (مستر)', role: 'تطبيق المدرسين', department_id: 'dept-product', desk: 1, status: 'working', tools: ['GitHub', 'Supabase'], current_task: 'مستر — قفل المرحلة الثانية', tasks_open: 0, projects: 1 },
    { id: 'nounou', name: 'بنّاء نونو', role: 'نظام الحضانة', department_id: 'dept-product', desk: 2, status: 'working', tools: ['GitHub', 'Supabase'], current_task: 'نونو — المرحلة الثانية', tasks_open: 0, projects: 1 },
    { id: 'aiba', name: 'بنّاء AIBA', role: 'المساعد التجاري', department_id: 'dept-product', desk: 3, status: 'idle', tools: ['GitHub', 'Supabase'], current_task: 'حسو — المرحلة الثانية', tasks_open: 0, projects: 1 },
    { id: 'agy', name: 'Antigravity', role: 'بنّاء مساعد (agy)', department_id: 'dept-product', desk: 4, status: 'working', tools: ['GitHub'], current_task: 'مهام بناء مساعدة', tasks_open: 0, projects: 2 },
    // الجودة والمراجعة
    { id: 'reviewers', name: 'المراجعون', role: 'كود + أمان + معايير', department_id: 'dept-qa', desk: 1, status: 'working', tools: ['GitHub'], current_task: 'مراجعة طلبات الدمج', tasks_open: 0, projects: 4 },
    // الاستكشاف والأفكار
    { id: 'explorers', name: 'المستكشفون', role: 'أبحاث وأفكار', department_id: 'dept-rnd', desk: 1, status: 'working', tools: ['Drive', 'Linear'], current_task: 'أبحاث وأفكار جديدة', tasks_open: 0, projects: 2 },
    // التسويق والسوشيال
    { id: 'marketing', name: 'فريق التسويق', role: 'سوشيال ميديا', department_id: 'dept-marketing', desk: 1, status: 'idle', tools: ['Instagram', 'Drive'], current_task: 'محتوى السوشيال', tasks_open: 0, projects: 1 },
  ],
}
