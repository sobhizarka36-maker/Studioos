/* StudioOS demo seed — rich, realistic Arabic/English data with dates
 * relative to today so the demo always feels alive. Runs only when the
 * clients store is empty. All money is integer minor units. */
import { db, initDB } from './db.js';
import { calcDoc } from './money.js';

const DAY = 86400000;

/** Timestamp `offsetDays` from today at a local time of day. */
function at(offsetDays, hour = 10, minute = 0) {
  const d = new Date(Date.now() + offsetDays * DAY);
  d.setHours(hour, minute, 0, 0);
  return d.getTime();
}

function stamp(obj, createdDaysAgo, updatedDaysAgo = createdDaysAgo) {
  obj.createdAt = at(-createdDaysAgo, 9, 15);
  obj.updatedAt = at(-updatedDaysAgo, 14, 30);
  return obj;
}

const DEFAULT_SETTINGS = {
  id: 'app',
  lang: 'ar',
  theme: 'dark',
  baseCurrency: 'USD',
  // rateScaled = rate × 1e6, meaning 1 foreign unit = rate base units:
  // 1 EUR = 1.08 USD -> 1080000; 1 SYP = 0.000075 USD -> 75.
  rates: { EUR: 1080000, SYP: 75 },
  studioName: 'StudioOS',
  studioEmail: '',
  invoiceSeq: 100,
  quoteSeq: 200,
  defaultTaxBps: 0,
  hourlyRateMinor: 3500,
  hourlyCurrency: 'USD',
};

function buildSeed() {
  const now = Date.now();

  const clients = [
    stamp({
      id: 'c1', name: 'ليلى منصور', company: 'مقهى بلوم — Bloom Café',
      email: 'layla@bloomcafe.example', phone: '+963 944 120 340',
      stage: 'lead', source: 'Instagram',
      notes: 'تواصلت عبر إنستغرام، تريد هوية جديدة ومنيو قبل افتتاح الفرع الثاني.',
      nextFollowUpAt: at(-2, 11), valueMinor: 90000, currency: 'USD',
      tags: ['هوية', 'مطاعم'],
    }, 6, 2),
    stamp({
      id: 'c2', name: 'Omar Haddad', company: 'Haddad Real Estate',
      email: 'omar@haddad-re.example', phone: '+961 70 555 214',
      stage: 'qualified', source: 'Referral',
      notes: 'Needs a bilingual landing page + lead form for a new tower launch in Beirut.',
      nextFollowUpAt: at(0, 16), valueMinor: 250000, currency: 'EUR',
      tags: ['web', 'real-estate'],
    }, 12, 1),
    stamp({
      id: 'c3', name: 'سارة الحلبي', company: 'متجر زهرة — Zahra Store',
      email: 'sara@zahrastore.example', phone: '+963 933 876 102',
      stage: 'proposal', source: 'Website',
      notes: 'أرسلنا عرض المتجر الإلكتروني، بانتظار ردها على خيار الدفع عند الاستلام.',
      nextFollowUpAt: at(2, 12), valueMinor: 180000, currency: 'USD',
      tags: ['e-commerce', 'متجر'],
    }, 20, 3),
    stamp({
      id: 'c4', name: 'كريم ناصر', company: 'Nasser Fitness',
      email: 'karim@nasserfitness.example', phone: '+971 50 214 8890',
      stage: 'negotiation', source: 'Instagram',
      notes: 'يتفاوض على باقة سوشيال ميديا شهرية (12 منشور + 4 ريلز). طلب خصم أول شهر.',
      nextFollowUpAt: at(-1, 18), valueMinor: 120000, currency: 'USD',
      tags: ['social-media', 'رياضة'],
    }, 15, 1),
    stamp({
      id: 'c5', name: 'Maya Khoury', company: 'Khoury Hotels',
      email: 'maya@khouryhotels.example', phone: '+961 3 902 447',
      stage: 'won', source: 'Referral',
      notes: 'عميلة دائمة منذ 2024. مشروع الهوية الحالي للفندق الجديد في جبيل.',
      nextFollowUpAt: at(7, 10), valueMinor: 540000, currency: 'EUR',
      tags: ['branding', 'hotels', 'vip'],
    }, 90, 1),
    stamp({
      id: 'c6', name: 'يوسف عزيز', company: 'Aziz Travel',
      email: 'youssef@aziztravel.example', phone: '+963 955 431 778',
      stage: 'lost', source: 'Cold outreach',
      notes: 'اختار وكالة أخرى بسبب السعر. إعادة التواصل بعد 3 أشهر.',
      nextFollowUpAt: null, valueMinor: 450000000, currency: 'SYP',
      tags: ['travel'],
    }, 40, 25),
  ];

  const projects = [
    stamp({
      id: 'p1', title: 'هوية بصرية — فندق الخوري جبيل', clientId: 'c5',
      status: 'in_progress', priority: 'high', progress: 65,
      description: 'شعار، دليل هوية، قرطاسية، ولافتات داخلية للفندق الجديد.',
      startAt: at(-18, 9), dueAt: at(3, 17),
      budgetMinor: 540000, currency: 'EUR', color: '#6d5cff',
    }, 18, 0),
    stamp({
      id: 'p2', title: 'Zahra Store — e-commerce website', clientId: 'c3',
      status: 'review', priority: 'high', progress: 85,
      description: 'متجر إلكتروني عربي/إنجليزي مع دفع عند الاستلام وإدارة مخزون.',
      startAt: at(-25, 9), dueAt: at(1, 17),
      budgetMinor: 180000, currency: 'USD', color: '#14b8a6',
    }, 25, 0),
    stamp({
      id: 'p3', title: 'حملة سوشيال ميديا — Nasser Fitness', clientId: 'c4',
      status: 'todo', priority: 'medium', progress: 0,
      description: 'خطة محتوى شهر: 12 منشور + 4 ريلز + قوالب ستوري.',
      startAt: at(2, 9), dueAt: at(9, 17),
      budgetMinor: 120000, currency: 'USD', color: '#f59e0b',
    }, 4, 1),
    stamp({
      id: 'p4', title: 'منيو وهوية مقهى بلوم', clientId: 'c1',
      status: 'in_progress', priority: 'medium', progress: 40,
      description: 'تحديث الشعار وتصميم منيو مطبوع ورقمي (QR) بفرعين.',
      startAt: at(-10, 9), dueAt: at(-2, 17),
      budgetMinor: 90000, currency: 'USD', color: '#ec4899',
    }, 10, 1),
    stamp({
      id: 'p5', title: 'Khoury Hotels — booking landing page', clientId: 'c5',
      status: 'done', priority: 'low', progress: 100,
      description: 'صفحة حجز موسمية ثنائية اللغة مع تتبع تحويلات.',
      startAt: at(-45, 9), dueAt: at(-12, 17),
      budgetMinor: 220000, currency: 'EUR', color: '#38bdf8',
    }, 45, 12),
  ];

  const tasks = [
    stamp({
      id: 't1', projectId: 'p1', title: 'اعتماد نسخة الشعار النهائية', status: 'doing',
      priority: 'high', dueAt: at(0, 15), notes: 'بانتظار رد مايا على النسخة الثالثة.',
      subtasks: [
        { id: 't1s1', title: 'تصدير SVG وPNG بخلفيات شفافة', done: true },
        { id: 't1s2', title: 'نسخة أحادية اللون للطباعة', done: true },
        { id: 't1s3', title: 'إرسال ملف الاعتماد PDF', done: false },
      ],
    }, 5, 0),
    stamp({
      id: 't2', projectId: 'p1', title: 'دليل الهوية — 24 صفحة', status: 'todo',
      priority: 'high', dueAt: at(3, 17), notes: 'ألوان، خطوط، استخدامات صحيحة وخاطئة.',
      subtasks: [
        { id: 't2s1', title: 'قسم الألوان والخطوط', done: false },
        { id: 't2s2', title: 'قسم التطبيقات', done: false },
      ],
    }, 5, 2),
    stamp({
      id: 't3', projectId: 'p1', title: 'بحث المنافسين ولوحة الإلهام', status: 'done',
      priority: 'medium', dueAt: at(-14, 17), notes: '', subtasks: [],
    }, 18, 14),
    stamp({
      id: 't4', projectId: 'p2', title: 'مراجعة صفحات المنتجات مع سارة', status: 'doing',
      priority: 'high', dueAt: at(0, 13), notes: 'جلسة مراجعة عبر مكالمة فيديو.',
      subtasks: [
        { id: 't4s1', title: 'صور المنتجات', done: true },
        { id: 't4s2', title: 'أوصاف عربي/إنجليزي', done: false },
        { id: 't4s3', title: 'أسعار الشحن للمحافظات', done: false },
      ],
    }, 3, 0),
    stamp({
      id: 't5', projectId: 'p2', title: 'اختبار الدفع عند الاستلام', status: 'todo',
      priority: 'high', dueAt: at(1, 12), notes: '', subtasks: [],
    }, 3, 1),
    stamp({
      id: 't6', projectId: 'p2', title: 'ربط النطاق وشهادة SSL', status: 'done',
      priority: 'medium', dueAt: at(-5, 17), notes: '', subtasks: [],
    }, 8, 5),
    stamp({
      id: 't7', projectId: 'p3', title: 'تقويم محتوى الشهر الأول', status: 'todo',
      priority: 'medium', dueAt: at(4, 17), notes: 'أفكار ريلز: تحدي 30 يوم.',
      subtasks: [
        { id: 't7s1', title: '12 فكرة منشور', done: false },
        { id: 't7s2', title: '4 سكربتات ريلز', done: false },
      ],
    }, 4, 2),
    stamp({
      id: 't8', projectId: 'p4', title: 'تصميم المنيو — وجهان', status: 'doing',
      priority: 'high', dueAt: at(-1, 17), notes: 'متأخر: بانتظار أسعار الأصناف الجديدة من ليلى.',
      subtasks: [
        { id: 't8s1', title: 'قسم المشروبات', done: true },
        { id: 't8s2', title: 'قسم الحلويات', done: false },
      ],
    }, 7, 1),
    stamp({
      id: 't9', projectId: 'p4', title: 'رمز QR لنسخة المنيو الرقمية', status: 'todo',
      priority: 'low', dueAt: at(2, 17), notes: '', subtasks: [],
    }, 7, 3),
    stamp({
      id: 't10', projectId: 'p5', title: 'تسليم الملفات النهائية', status: 'done',
      priority: 'low', dueAt: at(-12, 17), notes: 'تم التسليم والأرشفة.', subtasks: [],
    }, 14, 12),
  ];

  const logoSvg =
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">' +
        '<rect width="640" height="360" fill="#121922"/>' +
        '<text x="320" y="185" font-family="sans-serif" font-size="44" fill="#f5f7fa" text-anchor="middle">Khoury Hotels</text>' +
        '<text x="320" y="225" font-family="sans-serif" font-size="18" fill="#9aa7b8" text-anchor="middle">logo draft v3</text></svg>',
    );
  const briefText =
    'data:text/plain;charset=utf-8,' +
    encodeURIComponent(
      'Brief — Zahra Store e-commerce\n- Arabic/English storefront\n- Cash on delivery\n- Inventory for 300+ products\n- Launch target: this month\n',
    );

  const attachments = [
    stamp({
      id: 'a1', projectId: 'p1', name: 'khoury-logo-draft-v3.svg',
      type: 'image/svg+xml', mime: 'image/svg+xml', size: 1840, dataUrl: logoSvg,
    }, 2, 2),
    stamp({
      id: 'a2', projectId: 'p2', name: 'zahra-store-brief.txt',
      type: 'text/plain', mime: 'text/plain', size: 168, dataUrl: briefText,
    }, 20, 20),
    stamp({
      id: 'a3', projectId: 'p1', name: 'brand-references.txt',
      type: 'text/plain', mime: 'text/plain', size: 214,
      dataUrl:
        'data:text/plain;charset=utf-8,' +
        encodeURIComponent('References: boutique hotels in Byblos, warm stone + deep teal palette, serif display type.\n'),
    }, 15, 15),
  ];

  const entry = (id, projectId, description, startOffset, startHour, minutes, rateMinor, currency) => {
    const startedAt = at(startOffset, startHour);
    const endedAt = startedAt + minutes * 60000;
    return stamp({
      id, projectId, taskId: null, description, startedAt, endedAt,
      durationSec: minutes * 60, billable: true,
      hourlyRateMinor: rateMinor, currency,
    }, Math.abs(startOffset), Math.abs(startOffset));
  };

  const timeEntries = [
    entry('te1', 'p1', 'تطوير اتجاهات الشعار', -6, 10, 180, 3200, 'EUR'),
    entry('te2', 'p1', 'جلسة مراجعة مع العميلة', -4, 12, 60, 3200, 'EUR'),
    entry('te3', 'p2', 'بناء صفحات المنتجات', -5, 9, 240, 3500, 'USD'),
    entry('te4', 'p2', 'إصلاحات تجاوب الجوال', -2, 14, 95, 3500, 'USD'),
    entry('te5', 'p4', 'تصميم المنيو — مسودة أولى', -3, 11, 150, 3000, 'USD'),
    entry('te6', 'p3', 'بحث أفكار محتوى لياقة', -1, 16, 45, 3000, 'USD'),
    entry('te7', 'p5', 'تسليم ومراجعة نهائية', -12, 10, 120, 3200, 'EUR'),
    // Running timer, started ~40 minutes ago.
    stamp({
      id: 'te8', projectId: 'p1', taskId: 't1',
      description: 'تصدير ملفات الشعار النهائية',
      startedAt: now - 40 * 60000, endedAt: null, durationSec: null,
      billable: true, hourlyRateMinor: 3200, currency: 'EUR',
    }, 0, 0),
  ];

  const withTotals = (doc) => {
    const totals = calcDoc(doc);
    return { ...doc, ...totals, totalMinor: totals.total };
  };

  const quotes = [
    stamp(withTotals({
      id: 'q1', number: 'Q-198', clientId: 'c3', projectId: 'p2', status: 'sent',
      currency: 'USD', issuedAt: at(-9, 10), validUntil: at(5, 17), dueAt: at(5, 17),
      items: [
        { desc: 'تصميم وبناء متجر إلكتروني عربي/إنجليزي', qtyMilli: 1000, unitMinor: 140000 },
        { desc: 'إعداد الدفع عند الاستلام والشحن', qtyMilli: 1000, unitMinor: 25000 },
        { desc: 'تدريب على لوحة التحكم (ساعة)', qtyMilli: 2000, unitMinor: 7500 },
      ],
      discountType: 'percent', discountValue: 500, taxBps: 0,
      notes: 'يشمل دعمًا فنيًا لمدة 30 يومًا بعد الإطلاق.',
    }), 9, 4),
    stamp(withTotals({
      id: 'q2', number: 'Q-199', clientId: 'c2', projectId: null, status: 'draft',
      currency: 'EUR', issuedAt: at(-2, 10), validUntil: at(12, 17), dueAt: at(12, 17),
      items: [
        { desc: 'Landing page design (AR/EN)', qtyMilli: 1000, unitMinor: 160000 },
        { desc: 'Lead form + CRM integration', qtyMilli: 1000, unitMinor: 60000 },
        { desc: 'Copywriting per page', qtyMilli: 3000, unitMinor: 12000 },
      ],
      discountType: 'none', discountValue: 0, taxBps: 500,
      notes: 'Valid for 14 days. 50% upfront to book the slot.',
    }), 2, 1),
  ];

  const invoices = [
    stamp(withTotals({
      id: 'inv1', number: 'INV-097', clientId: 'c5', projectId: 'p5', status: 'paid',
      currency: 'EUR', issuedAt: at(-20, 10), dueAt: at(-6, 17),
      items: [
        { desc: 'Booking landing page — design & build', qtyMilli: 1000, unitMinor: 200000 },
        { desc: 'Analytics & conversion tracking setup', qtyMilli: 1000, unitMinor: 20000 },
      ],
      discountType: 'none', discountValue: 0, taxBps: 0,
      notes: 'شكرًا لثقتكم — Thank you for your business.',
    }), 20, 6),
    stamp(withTotals({
      id: 'inv2', number: 'INV-098', clientId: 'c3', projectId: 'p2', status: 'partial',
      currency: 'USD', issuedAt: at(-10, 10), dueAt: at(5, 17),
      items: [
        { desc: 'متجر زهرة الإلكتروني — الدفعة الأولى', qtyMilli: 1000, unitMinor: 120000 },
        { desc: 'تصميم قوالب سوشيال ميديا (10 قوالب)', qtyMilli: 10000, unitMinor: 4000 },
      ],
      discountType: 'fixed', discountValue: 10000, taxBps: 0,
      notes: 'الدفعة المتبقية عند الإطلاق النهائي.',
    }), 10, 3),
    stamp(withTotals({
      id: 'inv3', number: 'INV-099', clientId: 'c1', projectId: 'p4', status: 'overdue',
      currency: 'SYP', issuedAt: at(-24, 10), dueAt: at(-9, 17),
      items: [
        { desc: 'تحديث هوية مقهى بلوم', qtyMilli: 1000, unitMinor: 1200000000 },
        { desc: 'تصميم منيو مطبوع ورقمي', qtyMilli: 1000, unitMinor: 650000000 },
      ],
      discountType: 'percent', discountValue: 500, taxBps: 0,
      notes: 'يرجى التسديد خلال 14 يومًا من تاريخ الإصدار.',
    }), 24, 9),
  ];

  const payments = [
    stamp({
      id: 'pay1', invoiceId: 'inv1', amountMinor: invoices[0].total,
      currency: 'EUR', method: 'bank', paidAt: at(-6, 12),
      note: 'SEPA transfer received in full.',
    }, 6, 6),
    stamp({
      id: 'pay2', invoiceId: 'inv2', amountMinor: 60000,
      currency: 'USD', method: 'cash', paidAt: at(-3, 13),
      note: 'دفعة أولى نقدًا عند توقيع العقد.',
    }, 3, 3),
  ];

  const expenses = [
    stamp({ id: 'e1', title: 'Adobe Creative Cloud', category: 'software', vendor: 'Adobe', amountMinor: 5499, currency: 'USD', spentAt: at(-4, 9), date: at(-4, 9), notes: 'اشتراك شهري — كل التطبيقات', recurring: true }, 4),
    stamp({ id: 'e2', title: 'Figma Professional', category: 'software', vendor: 'Figma', amountMinor: 1500, currency: 'USD', spentAt: at(-7, 9), date: at(-7, 9), notes: '', recurring: true }, 7),
    stamp({ id: 'e3', title: 'استضافة ونطاق zahrastore', category: 'hosting', vendor: 'Hostinger', amountMinor: 8999, currency: 'USD', spentAt: at(-15, 10), date: at(-15, 10), notes: 'سنة كاملة — يعاد فوترتها للعميلة', recurring: false }, 15),
    stamp({ id: 'e4', title: 'صور مخزون — فنادق', category: 'assets', vendor: 'Envato Elements', amountMinor: 1650, currency: 'EUR', spentAt: at(-6, 15), date: at(-6, 15), notes: 'لمشروع فندق الخوري', recurring: true }, 6),
    stamp({ id: 'e5', title: 'خط عربي تجاري — رخصة', category: 'assets', vendor: 'Type foundry', amountMinor: 7900, currency: 'USD', spentAt: at(-18, 12), date: at(-18, 12), notes: 'رخصة استخدام تجاري للمشاريع', recurring: false }, 18),
    stamp({ id: 'e6', title: 'إنترنت الاستوديو', category: 'office', vendor: 'مزود محلي', amountMinor: 45000000, currency: 'SYP', spentAt: at(-8, 10), date: at(-8, 10), notes: 'فاتورة شهرية', recurring: true }, 8),
    stamp({ id: 'e7', title: 'قهوة واجتماع عميل', category: 'office', vendor: 'Bloom Café', amountMinor: 18000000, currency: 'SYP', spentAt: at(-2, 12), date: at(-2, 12), notes: 'اجتماع ليلى منصور', recurring: false }, 2),
    stamp({ id: 'e8', title: 'إعلان ممول — خدمات الهوية', category: 'marketing', vendor: 'Meta Ads', amountMinor: 6000, currency: 'USD', spentAt: at(-11, 18), date: at(-11, 18), notes: 'حملة جلب عملاء — 9 محادثات', recurring: false }, 11),
    stamp({ id: 'e9', title: 'مواصلات لاجتماع جبيل', category: 'transport', vendor: '', amountMinor: 2500, currency: 'USD', spentAt: at(-13, 8), date: at(-13, 8), notes: '', recurring: false }, 13),
  ];

  const posts = [
    stamp({ id: 'post1', title: 'قبل/بعد: هوية مقهى بلوم', platform: 'instagram', status: 'scheduled', scheduledAt: at(0, 19), clientId: 'c1', projectId: 'p4', caption: 'هوية جديدة لمقهى بلوم ☕ من الشعار إلى المنيو. رأيكم؟ #هوية_بصرية #تصميم', content: 'هوية جديدة لمقهى بلوم ☕ من الشعار إلى المنيو. رأيكم؟ #هوية_بصرية #تصميم' }, 3, 1),
    stamp({ id: 'post2', title: 'ريلز: 3 أخطاء في الشعار', platform: 'instagram', status: 'scheduled', scheduledAt: at(1, 18), clientId: null, projectId: null, caption: '3 أخطاء تدمر شعارك بدون ما تنتبه 👀 احفظ الريلز وشاركه مع صاحب مشروع.', content: '3 أخطاء تدمر شعارك بدون ما تنتبه 👀 احفظ الريلز وشاركه مع صاحب مشروع.' }, 2, 1),
    stamp({ id: 'post3', title: 'إطلاق متجر زهرة', platform: 'facebook', status: 'draft', scheduledAt: at(3, 12), clientId: 'c3', projectId: 'p2', caption: 'قريبًا: متجر زهرة بحلته الجديدة 🌸 تجربة تسوق عربية كاملة.', content: 'قريبًا: متجر زهرة بحلته الجديدة 🌸 تجربة تسوق عربية كاملة.' }, 1, 1),
    stamp({ id: 'post4', title: 'Case study: Khoury Hotels', platform: 'linkedin', status: 'scheduled', scheduledAt: at(4, 9), clientId: 'c5', projectId: 'p1', caption: 'How a refreshed identity lifted direct bookings for a boutique hotel group. Full case study soon.', content: 'How a refreshed identity lifted direct bookings for a boutique hotel group. Full case study soon.' }, 2, 2),
    stamp({ id: 'post5', title: 'تحدي اللياقة — تيزر', platform: 'tiktok', status: 'idea', scheduledAt: at(6, 20), clientId: 'c4', projectId: 'p3', caption: 'فكرة: تحدي 30 يوم مع كابتن كريم 💪', content: 'فكرة: تحدي 30 يوم مع كابتن كريم 💪' }, 1, 1),
    stamp({ id: 'post6', title: 'نصيحة ألوان سريعة', platform: 'instagram', status: 'published', scheduledAt: at(-2, 19), clientId: null, projectId: null, caption: 'قاعدة 60-30-10 لتوازن الألوان في أي تصميم 🎨', content: 'قاعدة 60-30-10 لتوازن الألوان في أي تصميم 🎨' }, 5, 2),
    stamp({ id: 'post7', title: 'خلف الكواليس: دليل هوية', platform: 'facebook', status: 'published', scheduledAt: at(-5, 13), clientId: 'c5', projectId: 'p1', caption: 'من داخل الاستوديو: كيف نبني دليل هوية من 24 صفحة؟', content: 'من داخل الاستوديو: كيف نبني دليل هوية من 24 صفحة؟' }, 8, 5),
  ];

  const brandingBody = [
    'عقد تصميم هوية بصرية',
    '',
    'حرر هذا العقد بتاريخ {{date}} بين {{studioName}} (المصمم) و{{clientName}} (العميل){{clientCompany}}.',
    '',
    '1. نطاق العمل: تصميم شعار ودليل هوية وتطبيقات أساسية لمشروع «{{projectTitle}}».',
    '2. الأتعاب: {{amount}}، تُدفع 50% مقدمًا و50% عند التسليم النهائي.',
    '3. المدة: يلتزم المصمم بالتسليم خلال {{durationDays}} يوم عمل من استلام الدفعة الأولى والمحتوى.',
    '4. التعديلات: تشمل الأتعاب جولتي تعديل؛ أي تعديلات إضافية تُحتسب بالساعة.',
    '5. الملكية: تنتقل ملكية التصاميم النهائية للعميل بعد سداد كامل الأتعاب.',
    '',
    'بريد العميل: {{clientEmail}}',
    'توقيع المصمم: ____________    توقيع العميل: ____________',
  ].join('\n');

  const socialBody = [
    'عقد إدارة سوشيال ميديا',
    '',
    'حرر هذا العقد بتاريخ {{date}} بين {{studioName}} و{{clientName}} لإدارة حسابات «{{projectTitle}}».',
    '',
    '1. الخدمات: {{postsPerMonth}} منشور شهريًا + تقارير أداء شهرية.',
    '2. الأتعاب الشهرية: {{amount}} تُدفع مقدمًا في بداية كل شهر.',
    '3. يعتمد العميل المحتوى قبل النشر بـ 48 ساعة على الأقل.',
    '4. يمكن إنهاء العقد بإشعار خطي قبل 30 يومًا.',
    '',
    'بريد العميل: {{clientEmail}}',
    'توقيع المصمم: ____________    توقيع العميل: ____________',
  ].join('\n');

  const templates = [
    stamp({ id: 'tpl1', name: 'عقد تصميم هوية بصرية', type: 'contract', body: brandingBody, content: brandingBody }, 60, 30),
    stamp({ id: 'tpl2', name: 'عقد إدارة سوشيال ميديا', type: 'contract', body: socialBody, content: socialBody }, 55, 20),
  ];

  const contracts = [
    stamp({
      id: 'ct1', title: 'عقد هوية فندق الخوري', clientId: 'c5', projectId: 'p1',
      templateId: 'tpl1', status: 'signed', signedAt: at(-18, 12),
      body: brandingBody
        .replaceAll('{{date}}', new Date(at(-18)).toLocaleDateString('ar-SY-u-nu-latn'))
        .replaceAll('{{studioName}}', 'StudioOS')
        .replaceAll('{{clientName}}', 'Maya Khoury')
        .replaceAll('{{clientCompany}}', ' — Khoury Hotels')
        .replaceAll('{{projectTitle}}', 'هوية بصرية — فندق الخوري جبيل')
        .replaceAll('{{amount}}', '€5,400.00')
        .replaceAll('{{durationDays}}', '21')
        .replaceAll('{{clientEmail}}', 'maya@khouryhotels.example'),
    }, 18, 18),
    stamp({
      id: 'ct2', title: 'عقد سوشيال ميديا — Nasser Fitness', clientId: 'c4', projectId: 'p3',
      templateId: 'tpl2', status: 'draft', signedAt: null, body: socialBody,
    }, 2, 1),
  ];

  // Normalize seed records to the shared data contract used by all views.
  const rateFor = (currency) =>
    currency === 'EUR' ? 1080000 : currency === 'SYP' ? 75 : 1000000;
  const normProjects = projects.map((pr) => ({
    ...pr,
    status: pr.status.replace('_', '-'),
    deadline: pr.dueAt,
  }));
  const normTasks = [];
  for (const t of tasks) {
    const { subtasks, ...rest } = t;
    normTasks.push({
      ...rest, parentTaskId: null, done: t.status === 'done',
      estimateMinutes: t.estimateMinutes ?? null, note: t.notes || '',
    });
    for (const sub of subtasks || []) {
      normTasks.push({
        id: sub.id, projectId: t.projectId, parentTaskId: t.id,
        title: sub.title, done: !!sub.done, dueAt: null,
        estimateMinutes: null, note: '',
        createdAt: t.createdAt, updatedAt: t.updatedAt,
      });
    }
  }
  const normAttachments = attachments.map((a) => {
    const text = decodeURIComponent(a.dataUrl.slice(a.dataUrl.indexOf(',') + 1));
    const blob = new Blob([text], { type: a.mime });
    return {
      ...a, fileName: a.name, mimeType: a.mime, blob, size: blob.size,
    };
  });
  const normPayments = payments.map((pay) => ({ ...pay, rateScaled: rateFor(pay.currency) }));
  const normExpenses = expenses.map((e) => ({
    ...e, rateScaled: rateFor(e.currency), note: e.notes || '', projectId: e.projectId ?? null,
  }));
  const normTime = timeEntries.map((te) => ({ ...te, note: te.description || '' }));

  return {
    clients, projects: normProjects, tasks: normTasks, attachments: normAttachments,
    timeEntries: normTime, quotes, invoices, payments: normPayments,
    expenses: normExpenses, posts, templates, contracts,
  };
}

/**
 * Seed demo data when the clients store is empty.
 * Returns true when seeding happened. Existing settings are preserved;
 * defaults are written only when no settings record exists.
 */
export async function seedIfEmpty() {
  await initDB();
  const existingSettings = await db.get('settings', 'app');
  if (!existingSettings) {
    await db.put('settings', {
      ...DEFAULT_SETTINGS,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    });
  }

  const clients = await db.all('clients');
  if (clients.length > 0) return false;

  const seed = buildSeed();
  for (const [store, rows] of Object.entries(seed)) {
    for (const row of rows) {
      await db.put(store, row);
    }
  }
  await db.put('meta', {
    id: 'seed',
    version: 1,
    seededAt: Date.now(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  });
  return true;
}
