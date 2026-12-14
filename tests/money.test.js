// tests/money.test.js — اختبارات وحدة حسابات المال في StudioOS
//
// وحدة ES نقية: لا تستخدم DOM إطلاقًا، فتعمل في المتصفح (tests/tests.html)
// وفي Node على حدّ سواء:
//
//   import { runTests } from './tests/money.test.js';
//   const { passed, failed, results } = runTests();
//
// العقد المُختبَر (js/money.js):
//   - كل المبالغ أعداد صحيحة بوحدة صغرى (minor)، والكميات qtyMilli (×1000)،
//     وأسعار الصرف rateScaled (×1e6)، والنسب bps (نقطة أساس = 0.01%).
//   - التقريب دائمًا half-up (النصف يُقرَّب لأعلى)، مرة واحدة لكل مرحلة.
//   - الخصم يُطبَّق قبل الضريبة.

import {
  parseMoney,
  fmtMoney,
  parseQty,
  fmtQty,
  lineTotal,
  calcDoc,
  parseRate,
  fmtRate,
  convertMinor,
} from '../js/money.js';

// تطبيع الأرقام العربية المشرقية (٠١٢٣٤٥٦٧٨٩) والفاصلة العربية (٫)
// إلى أرقام لاتينية ونقطة، حتى لا ترتبط اختبارات التنسيق بلغة العرض.
function normalizeDigits(value) {
  return String(value)
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',');
}

export function runTests() {
  const results = [];

  function record(name, ok, detail) {
    results.push({ name, ok: Boolean(ok), detail: detail || '' });
  }

  // مقارنة مساواة صارمة مع رسالة واضحة عند الفشل.
  function eq(name, actual, expected) {
    const ok = Object.is(actual, expected);
    record(
      name,
      ok,
      ok ? `${String(actual)}` : `expected ${String(expected)}, got ${String(actual)}`
    );
  }

  // فحص أن ناتج تنسيق يحتوي نمطًا معيّنًا بعد تطبيع الأرقام العربية.
  function fmtHas(name, formatted, pattern) {
    const text = normalizeDigits(formatted);
    const ok = pattern.test(text);
    record(name, ok, ok ? text : `expected /${pattern.source}/ in "${text}"`);
  }

  // تنفيذ مجموعة اختبارات مع عزل الاستثناءات: خطأ في اختبار واحد
  // لا يجب أن يُسقط بقية المجموعة.
  function group(label, fn) {
    try {
      fn();
    } catch (err) {
      record(`${label} — threw`, false, String((err && err.message) || err));
    }
  }

  // ---------------------------------------------------------------- parseMoney
  group('parseMoney', () => {
    eq('parseMoney("19.99") = 1999', parseMoney('19.99'), 1999);
    eq('parseMoney("19,99") = 1999 (فاصلة عشرية)', parseMoney('19,99'), 1999);
    eq('parseMoney("١٩٫٩٩") = 1999 (أرقام عربية)', parseMoney('١٩٫٩٩'), 1999);
    eq('parseMoney("19") = 1900', parseMoney('19'), 1900);
    eq('parseMoney("19.9") = 1990', parseMoney('19.9'), 1990);
    eq('parseMoney("0.05") = 5', parseMoney('0.05'), 5);
    eq('parseMoney("0") = 0', parseMoney('0'), 0);
    eq('parseMoney("0.00") = 0', parseMoney('0.00'), 0);
    eq('parseMoney(" 19.99 ") يتجاهل المسافات الطرفية', parseMoney(' 19.99 '), 1999);
    eq('parseMoney("1000000") = 100000000', parseMoney('1000000'), 100000000);
    eq(
      'parseMoney("123456789.99") دقيق بلا فقدان',
      parseMoney('123456789.99'),
      12345678999
    );
    eq(
      'parseMoney("١٢٣٤٥٦٧٨٩٫٩٩") مبلغ عربي كبير دقيق',
      parseMoney('١٢٣٤٥٦٧٨٩٫٩٩'),
      12345678999
    );

    eq('parseMoney("") = null', parseMoney(''), null);
    eq('parseMoney("   ") = null', parseMoney('   '), null);
    eq('parseMoney("abc") = null', parseMoney('abc'), null);
    eq('parseMoney("12a") = null', parseMoney('12a'), null);
    eq('parseMoney("a12") = null', parseMoney('a12'), null);
    eq('parseMoney("1.2.3") = null', parseMoney('1.2.3'), null);
    eq('parseMoney("--5") = null', parseMoney('--5'), null);
    eq('parseMoney(".") = null', parseMoney('.'), null);
  });

  // ----------------------------------------------------------------- fmtMoney
  group('fmtMoney', () => {
    fmtHas('fmtMoney(1999, "USD") يعرض 19.99', fmtMoney(1999, 'USD'), /19[.,]99/);
    fmtHas('fmtMoney(5, "USD") يعرض 0.05', fmtMoney(5, 'USD'), /0[.,]05/);
    fmtHas('fmtMoney(0, "USD") يعرض صفرًا', fmtMoney(0, 'USD'), /0/);
    fmtHas('fmtMoney(1900, "EUR") يعرض 19', fmtMoney(1900, 'EUR'), /19/);
    fmtHas(
      'fmtMoney(123456789, "SYP") يعرض كل الأرقام دون فقدان',
      fmtMoney(123456789, 'SYP'),
      /1[.,\s]?234[.,\s]?567[.,\s]?89|1234567[.,]89/
    );
    // ذهاب وإياب: تنسيق ثم تحليل الأرقام المستخرجة يجب أن يعيد القيمة نفسها
    // متى كان التنسيق بأرقام لاتينية/عربية قابلة للتحليل.
    const formatted = normalizeDigits(fmtMoney(1999, 'USD'));
    const numeric = formatted.replace(/[^0-9.,]/g, '');
    eq('fmtMoney ثم parseMoney يعيد 1999', parseMoney(numeric), 1999);
  });

  // ----------------------------------------------------------------- parseQty
  group('parseQty', () => {
    eq('parseQty("1.5") = 1500', parseQty('1.5'), 1500);
    eq('parseQty("1,5") = 1500 (فاصلة عشرية)', parseQty('1,5'), 1500);
    eq('parseQty("١٫٥") = 1500 (أرقام عربية)', parseQty('١٫٥'), 1500);
    eq('parseQty("2") = 2000', parseQty('2'), 2000);
    eq('parseQty("0.001") = 1', parseQty('0.001'), 1);
    eq('parseQty("0.25") = 250', parseQty('0.25'), 250);
    eq('parseQty("2.750") = 2750', parseQty('2.750'), 2750);
    eq('parseQty("0") = 0', parseQty('0'), 0);
    eq('parseQty(" 3.5 ") يتجاهل المسافات الطرفية', parseQty(' 3.5 '), 3500);
    eq('parseQty("1000") = 1000000', parseQty('1000'), 1000000);

    eq('parseQty("") = null', parseQty(''), null);
    eq('parseQty("abc") = null', parseQty('abc'), null);
    eq('parseQty("1.2.3") = null', parseQty('1.2.3'), null);
    eq('parseQty("1a") = null', parseQty('1a'), null);
  });

  // ------------------------------------------------------------------- fmtQty
  group('fmtQty', () => {
    fmtHas('fmtQty(1500) يعرض 1.5', fmtQty(1500), /1[.,]5/);
    fmtHas('fmtQty(2000) يعرض 2', fmtQty(2000), /2/);
    fmtHas('fmtQty(1) يعرض 0.001', fmtQty(1), /0[.,]001/);
    fmtHas('fmtQty(250) يعرض 0.25', fmtQty(250), /0[.,]25/);
    fmtHas('fmtQty(0) يعرض صفرًا', fmtQty(0), /0/);
  });

  // ---------------------------------------------------------------- lineTotal
  group('lineTotal', () => {
    eq('lineTotal(1000, 1999) = 1999 (كمية صحيحة)', lineTotal(1000, 1999), 1999);
    eq('lineTotal(2000, 1000) = 2000', lineTotal(2000, 1000), 2000);
    // مثال العقد: 1.5 × 333 = 499.5 تُقرَّب half-up إلى 500.
    eq('lineTotal(1500, 333) = 500 (499.5 half-up)', lineTotal(1500, 333), 500);
    eq('lineTotal(500, 333) = 167 (166.5 half-up)', lineTotal(500, 333), 167);
    eq('lineTotal(1, 500) = 1 (0.5 half-up)', lineTotal(1, 500), 1);
    eq('lineTotal(1, 499) = 0 (0.499 تُقرَّب لأسفل)', lineTotal(1, 499), 0);
    eq('lineTotal(1, 1) = 0', lineTotal(1, 1), 0);
    eq('lineTotal(333, 300) = 100 (99.9)', lineTotal(333, 300), 100);
    eq('lineTotal(2750, 1999) = 5497 (5497.25)', lineTotal(2750, 1999), 5497);
    eq('lineTotal(2500, 1000) = 2500 (كمية كسرية)', lineTotal(2500, 1000), 2500);
    eq('lineTotal(0, 9999) = 0 (كمية صفر)', lineTotal(0, 9999), 0);
    eq('lineTotal(1500, 0) = 0 (سعر صفر)', lineTotal(1500, 0), 0);
    eq(
      'lineTotal(123456, 78901) = 9740802',
      lineTotal(123456, 78901),
      9740802
    );
    // حاصل الضرب الوسيط يتجاوز 2^53: أي حساب بفاصلة عائمة يفقد الدقة هنا.
    eq(
      'lineTotal(999999, 88888888) دقيق رغم ضخامة الوسيط',
      lineTotal(999999, 88888888),
      88888799111
    );
  });

  // ------------------------------------------------------------------ calcDoc
  group('calcDoc', () => {
    const doc = (overrides) =>
      calcDoc(
        Object.assign(
          { items: [], discountType: 'none', discountValue: 0, taxBps: 0 },
          overrides
        )
      );

    const check = (name, actual, expected) => {
      const ok =
        actual &&
        actual.subtotal === expected.subtotal &&
        actual.discount === expected.discount &&
        actual.tax === expected.tax &&
        actual.total === expected.total;
      record(
        name,
        ok,
        ok
          ? JSON.stringify(actual)
          : `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
      );
    };

    check('calcDoc بلا بنود = أصفار', doc({}), {
      subtotal: 0,
      discount: 0,
      tax: 0,
      total: 0,
    });

    check(
      'calcDoc بندين بلا خصم ولا ضريبة',
      doc({
        items: [
          { desc: 'تصميم شعار', qtyMilli: 2000, unitMinor: 1000 },
          { desc: 'بطاقة أعمال', qtyMilli: 1000, unitMinor: 500 },
        ],
      }),
      { subtotal: 2500, discount: 0, tax: 0, total: 2500 }
    );

    check(
      'calcDoc كمية كسرية: 1.5 × 333 = 500',
      doc({ items: [{ desc: 'ساعات عمل', qtyMilli: 1500, unitMinor: 333 }] }),
      { subtotal: 500, discount: 0, tax: 0, total: 500 }
    );

    // التقريب لكل بند على حدة: كل بند 0.5 × 333 = 166.5 ← 167، والمجموع 334.
    check(
      'calcDoc تقريب كل بند على حدة قبل الجمع',
      doc({
        items: [
          { desc: 'أ', qtyMilli: 500, unitMinor: 333 },
          { desc: 'ب', qtyMilli: 500, unitMinor: 333 },
        ],
      }),
      { subtotal: 334, discount: 0, tax: 0, total: 334 }
    );

    check(
      'calcDoc بنود صفرية الكمية/السعر لا تؤثر',
      doc({
        items: [
          { desc: 'مجاني', qtyMilli: 1000, unitMinor: 0 },
          { desc: 'ملغي', qtyMilli: 0, unitMinor: 9999 },
          { desc: 'فعلي', qtyMilli: 1000, unitMinor: 700 },
        ],
      }),
      { subtotal: 700, discount: 0, tax: 0, total: 700 }
    );

    // خصم 10% (1000 bps) ثم ضريبة 5% (500 bps) على ما بعد الخصم:
    // 10000 − 1000 = 9000، ضريبة 450، إجمالي 9450. (الخصم قبل الضريبة)
    check(
      'calcDoc خصم نسبة 10% قبل ضريبة 5%',
      doc({
        items: [{ desc: 'مشروع', qtyMilli: 1000, unitMinor: 10000 }],
        discountType: 'percent',
        discountValue: 1000,
        taxBps: 500,
      }),
      { subtotal: 10000, discount: 1000, tax: 450, total: 9450 }
    );

    check(
      'calcDoc خصم ثابت 500 بلا ضريبة',
      doc({
        items: [{ desc: 'مشروع', qtyMilli: 1000, unitMinor: 2500 }],
        discountType: 'fixed',
        discountValue: 500,
      }),
      { subtotal: 2500, discount: 500, tax: 0, total: 2000 }
    );

    check(
      'calcDoc خصم ثابت ثم ضريبة على الباقي',
      doc({
        items: [{ desc: 'مشروع', qtyMilli: 1000, unitMinor: 10000 }],
        discountType: 'fixed',
        discountValue: 2000,
        taxBps: 1000,
      }),
      { subtotal: 10000, discount: 2000, tax: 800, total: 8800 }
    );

    // تقريب half-up مرة واحدة لكل مرحلة:
    // خصم 10% من 999 = 99.9 ← 100؛ الخاضع 899؛ ضريبة 10% = 89.9 ← 90.
    check(
      'calcDoc تقريب الخصم والضريبة half-up مرة لكل مرحلة',
      doc({
        items: [{ desc: 'مشروع', qtyMilli: 1000, unitMinor: 999 }],
        discountType: 'percent',
        discountValue: 1000,
        taxBps: 1000,
      }),
      { subtotal: 999, discount: 100, tax: 90, total: 989 }
    );

    // ضريبة 5% من 1050 = 52.5 ← 53 (half-up، لا تقريب مصرفي).
    check(
      'calcDoc ضريبة 52.5 تُقرَّب لأعلى إلى 53',
      doc({
        items: [{ desc: 'مشروع', qtyMilli: 1000, unitMinor: 1050 }],
        taxBps: 500,
      }),
      { subtotal: 1050, discount: 0, tax: 53, total: 1103 }
    );

    // خصم 2.5% (250 bps) من 1001 = 25.025 ← 25.
    check(
      'calcDoc خصم نسبة كسرية 2.5%',
      doc({
        items: [{ desc: 'مشروع', qtyMilli: 1000, unitMinor: 1001 }],
        discountType: 'percent',
        discountValue: 250,
      }),
      { subtotal: 1001, discount: 25, tax: 0, total: 976 }
    );

    check(
      'calcDoc خصم 100% يصفّر الإجمالي والضريبة',
      doc({
        items: [{ desc: 'مشروع', qtyMilli: 3000, unitMinor: 3333 }],
        discountType: 'percent',
        discountValue: 10000,
        taxBps: 1100,
      }),
      { subtotal: 9999, discount: 9999, tax: 0, total: 0 }
    );

    check(
      'calcDoc خصم ثابت يساوي المجموع يصفّر الإجمالي',
      doc({
        items: [{ desc: 'مشروع', qtyMilli: 1000, unitMinor: 4200 }],
        discountType: 'fixed',
        discountValue: 4200,
        taxBps: 500,
      }),
      { subtotal: 4200, discount: 4200, tax: 0, total: 0 }
    );

    // مبالغ SYP ضخمة: الوسائط تتجاوز دقة الفاصلة العائمة، والنتيجة يجب
    // أن تبقى دقيقة تمامًا (خصم 3.33%، ضريبة 11%).
    check(
      'calcDoc مبالغ ضخمة بدقة كاملة',
      doc({
        items: [{ desc: 'مشروع ضخم', qtyMilli: 1000, unitMinor: 123456789012 }],
        discountType: 'percent',
        discountValue: 333,
        taxBps: 1100,
      }),
      {
        subtotal: 123456789012,
        discount: 4111111074,
        tax: 13128024573,
        total: 132473702511,
      }
    );
  });

  // ---------------------------------------------------------------- parseRate
  group('parseRate', () => {
    eq('parseRate("1.08") = 1080000', parseRate('1.08'), 1080000);
    eq('parseRate("1,08") = 1080000 (فاصلة عشرية)', parseRate('1,08'), 1080000);
    eq('parseRate("١٫٠٨") = 1080000 (أرقام عربية)', parseRate('١٫٠٨'), 1080000);
    eq('parseRate("1") = 1000000', parseRate('1'), 1000000);
    eq('parseRate("14500") = 14500000000 (سعر SYP)', parseRate('14500'), 14500000000);
    eq('parseRate("0.00007") = 70 (سعر صغير)', parseRate('0.00007'), 70);
    eq('parseRate("1.123456") = 1123456', parseRate('1.123456'), 1123456);
    eq('parseRate(" 1.08 ") يتجاهل المسافات الطرفية', parseRate(' 1.08 '), 1080000);

    eq('parseRate("") = null', parseRate(''), null);
    eq('parseRate("abc") = null', parseRate('abc'), null);
    eq('parseRate("1.2.3") = null', parseRate('1.2.3'), null);
  });

  // ------------------------------------------------------------------ fmtRate
  group('fmtRate', () => {
    fmtHas('fmtRate(1080000) يعرض 1.08', fmtRate(1080000), /1[.,]08/);
    fmtHas('fmtRate(1000000) يعرض 1', fmtRate(1000000), /1/);
    fmtHas('fmtRate(70) يعرض 0.00007', fmtRate(70), /0[.,]00007/);
    fmtHas('fmtRate(14500000000) يعرض 14500', fmtRate(14500000000), /14[.,\s]?500/);
  });

  // -------------------------------------------------------------- convertMinor
  group('convertMinor', () => {
    // مثال العقد: 100.00 EUR بسعر 1.08 = 108.00 USD.
    eq(
      'convertMinor(10000, 1080000) = 10800 (مثال EUR→USD)',
      convertMinor(10000, 1080000),
      10800
    );
    eq('convertMinor بسعر 1 لا يغيّر المبلغ', convertMinor(12345, 1000000), 12345);
    eq('convertMinor(0, أي سعر) = 0', convertMinor(0, 1080000), 0);
    eq('convertMinor(1, 1500000) = 2 (1.5 half-up)', convertMinor(1, 1500000), 2);
    eq('convertMinor(3, 1500000) = 5 (4.5 half-up)', convertMinor(3, 1500000), 5);
    eq(
      'convertMinor(1, 1499999) = 1 (1.499999 تُقرَّب لأسفل)',
      convertMinor(1, 1499999),
      1
    );
    eq(
      'convertMinor(100, 14500000000) = 1450000 (USD→SYP)',
      convertMinor(100, 14500000000),
      1450000
    );
    // 14,500,000.00 SYP بسعر 0.000069 = 1000.50 USD ← 100050 minor.
    eq(
      'convertMinor مبلغ SYP كبير بسعر صغير',
      convertMinor(1450000000, 69),
      100050
    );
    eq(
      'convertMinor مبلغ SYP ضخم بدقة كاملة',
      convertMinor(98765432109876, 69),
      6814814816
    );
    // حاصل الضرب الوسيط ~1.3e20 يتجاوز 2^53 بكثير: الفاصلة العائمة
    // تفقد هنا، والحساب الصحيح (BigInt) وحده يعطي النتيجة الدقيقة.
    eq(
      'convertMinor(123456789012345, 1080000) دقيق رغم ضخامة الوسيط',
      convertMinor(123456789012345, 1080000),
      133333332133333
    );
  });

  // ------------------------------------------------------- سلامة الأنواع/الدقة
  group('integrity', () => {
    const docResult = calcDoc({
      items: [{ desc: 'x', qtyMilli: 1500, unitMinor: 333 }],
      discountType: 'percent',
      discountValue: 333,
      taxBps: 777,
    });
    record(
      'كل مخرجات calcDoc أعداد صحيحة',
      [docResult.subtotal, docResult.discount, docResult.tax, docResult.total].every(
        Number.isInteger
      ),
      JSON.stringify(docResult)
    );
    record(
      'lineTotal وconvertMinor يعيدان أعدادًا صحيحة',
      Number.isInteger(lineTotal(1500, 333)) &&
        Number.isInteger(convertMinor(10000, 1080000)),
      ''
    );
    // هوية محاسبية: total = subtotal − discount + tax دائمًا.
    const identity = calcDoc({
      items: [
        { desc: 'أ', qtyMilli: 2750, unitMinor: 1999 },
        { desc: 'ب', qtyMilli: 333, unitMinor: 777 },
      ],
      discountType: 'percent',
      discountValue: 1234,
      taxBps: 1100,
    });
    eq(
      'الهوية: total = subtotal − discount + tax',
      identity.total,
      identity.subtotal - identity.discount + identity.tax
    );
  });

  const passed = results.filter((r) => r.ok).length;
  return { passed, failed: results.length - passed, results };
}
