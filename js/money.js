/* StudioOS money — integer minor units everywhere, no float arithmetic.
 *
 * Conventions:
 *  - Money amounts are integer minor units (cents): 1999 = 19.99.
 *  - Quantities are integer milli-units: 2500 = 2.5.
 *  - Discount percent / tax are basis points: 1500 bps = 15%.
 *  - Exchange rates are scaled by 1e6: rateScaled 1080000 means
 *    1 unit of foreign currency = 1.08 units of base currency.
 * All multiplication/division goes through BigInt with half-up rounding.
 */

const ARABIC_DIGITS = {
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
};

/**
 * Normalize a user-typed decimal string to { negative, intPart, fracPart }
 * digit strings, or return null when the input is not a plain number.
 * Accepts Arabic-Indic digits, '٫' as decimal mark, '٬'/spaces as grouping,
 * '19.99', '19,99', '1,234.56', '1.234,56' and a leading currency symbol.
 * When commaThreeAsThousands is set, a lone comma followed by exactly
 * three digits ('1,234') is read as a thousands separator (money), not a
 * decimal comma (quantities/rates keep the decimal reading).
 */
function normalizeDecimal(input, { commaThreeAsThousands = false } = {}) {
  if (input === null || input === undefined) return null;
  let s = String(input).trim();
  if (!s) return null;

  s = s.replace(/[٠-٩۰-۹]/g, (ch) => ARABIC_DIGITS[ch]);
  s = s.replace(/٫/g, '.'); // Arabic decimal separator
  s = s.replace(/٬/g, ''); // Arabic thousands separator
  s = s.replace(/[\s  ']/g, ''); // grouping spaces / apostrophes
  s = s.replace(/^[$€£¥₺]/, '').replace(/[$€£¥₺]$/, '');

  let negative = false;
  if (s.startsWith('+') || s.startsWith('-') || s.startsWith('−')) {
    negative = s[0] !== '+';
    s = s.slice(1);
  }
  if (!s || !/^[\d.,]+$/.test(s)) return null;

  const hasDot = s.includes('.');
  const hasComma = s.includes(',');

  if (hasDot && hasComma) {
    // The last separator is the decimal mark; the other groups thousands.
    const decimalSep = s.lastIndexOf('.') > s.lastIndexOf(',') ? '.' : ',';
    const groupSep = decimalSep === '.' ? ',' : '.';
    s = s.split(groupSep).join('');
    if (s.split(decimalSep).length !== 2) return null;
    s = s.replace(decimalSep, '.');
  } else if (hasComma) {
    const parts = s.split(',');
    if (parts.length > 2) {
      const last = parts[parts.length - 1];
      if (last.length >= 1 && last.length <= 2) {
        s = parts.slice(0, -1).join('') + '.' + last;
      } else {
        s = parts.join('');
      }
    } else if (commaThreeAsThousands && parts[1].length === 3 && parts[0].length >= 1 && parts[0] !== '0') {
      s = parts.join('');
    } else {
      s = parts.join('.');
    }
  } else if (hasDot && s.split('.').length > 2) {
    // '1.234.567' — European thousands grouping, no fraction.
    const parts = s.split('.');
    if (!parts.slice(1).every((p) => p.length === 3)) return null;
    s = parts.join('');
  }

  const m = s.match(/^(\d*)(?:\.(\d*))?$/);
  if (!m) return null;
  const intPart = m[1] || '';
  const fracPart = m[2] || '';
  if (!intPart && !fracPart) return null;
  return { negative, intPart: intPart || '0', fracPart };
}

/** Parse a decimal string into an integer scaled by 10^scaleDigits (half-up). */
function parseScaled(input, scaleDigits, options) {
  const norm = normalizeDecimal(input, options);
  if (!norm) return null;
  const { negative, intPart, fracPart } = norm;

  let scaled = BigInt(intPart) * 10n ** BigInt(scaleDigits);
  if (fracPart) {
    const kept = fracPart.slice(0, scaleDigits).padEnd(scaleDigits, '0');
    scaled += BigInt(kept || '0');
    // Half-up on the first dropped digit.
    const dropped = fracPart.slice(scaleDigits);
    if (dropped && dropped[0] >= '5') scaled += 1n;
  }
  const value = Number(negative ? -scaled : scaled);
  return Number.isSafeInteger(value) ? value : null;
}

/** Half-up division for BigInts: round(numerator / denominator), ties away from zero. */
function divHalfUp(numerator, denominator) {
  const neg = numerator < 0n;
  const abs = neg ? -numerator : numerator;
  const q = (abs * 2n + denominator) / (denominator * 2n);
  return neg ? -q : q;
}

function toInt(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

/* ------------------------------ parsing ------------------------------ */

/** '19.99' | '19,99' | '١٩٫٩٩' -> 1999. Invalid -> null. */
export function parseMoney(str) {
  return parseScaled(str, 2, { commaThreeAsThousands: true });
}

/** '2.5' | '2,5' -> 2500 (milli-units). Invalid -> null. */
export function parseQty(str) {
  return parseScaled(str, 3);
}

/** '1.08' -> 1080000, '0.000075' -> 75. Non-positive/invalid -> null. */
export function parseRate(str) {
  const value = parseScaled(str, 6);
  return value !== null && value > 0 ? value : null;
}

/* ----------------------------- formatting ---------------------------- */

function currentLang() {
  try {
    return localStorage.getItem('studioos-lang') === 'en' ? 'en' : 'ar';
  } catch {
    return 'ar';
  }
}

export function fmtMoney(minor, currency = 'USD') {
  const amount = toInt(minor);
  const code = String(currency || 'USD').toUpperCase();
  const locale = currentLang() === 'en' ? 'en-US' : 'ar-SY-u-nu-latn';
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: code,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount / 100);
  } catch {
    return `${(amount / 100).toFixed(2)} ${code}`;
  }
}

/** 2500 -> '2.5', 2000 -> '2', 125 -> '0.125'. */
export function fmtQty(qtyMilli) {
  const q = toInt(qtyMilli);
  const sign = q < 0 ? '-' : '';
  const abs = Math.abs(q);
  const intPart = Math.trunc(abs / 1000);
  const frac = String(abs % 1000).padStart(3, '0').replace(/0+$/, '');
  return sign + intPart + (frac ? '.' + frac : '');
}

/** 1080000 -> '1.08', 75 -> '0.000075', 1000000 -> '1'. Dot always, so the
 *  value round-trips through parseRate when shown in an input. */
export function fmtRate(rateScaled) {
  const r = toInt(rateScaled);
  const sign = r < 0 ? '-' : '';
  const abs = Math.abs(r);
  const intPart = Math.trunc(abs / 1000000);
  const frac = String(abs % 1000000).padStart(6, '0').replace(/0+$/, '');
  return sign + intPart + (frac ? '.' + frac : '');
}

/* ----------------------------- arithmetic ---------------------------- */

/** Line total in minor units: qtyMilli × unitMinor / 1000, half-up. */
export function lineTotal(qtyMilli, unitMinor) {
  const product = BigInt(toInt(qtyMilli)) * BigInt(toInt(unitMinor));
  return Number(divHalfUp(product, 1000n));
}

/**
 * Totals for a quote/invoice document, all integer minor units.
 * doc = { items: [{desc, qtyMilli, unitMinor}],
 *         discountType: 'percent'|'fixed'|'none',
 *         discountValue: bps when percent, minor when fixed,
 *         taxBps }
 */
export function calcDoc(doc) {
  const d = doc || {};
  const items = Array.isArray(d.items) ? d.items : [];
  const subtotal = items.reduce(
    (sum, item) => sum + lineTotal(item && item.qtyMilli, item && item.unitMinor),
    0,
  );

  let discount = 0;
  if (d.discountType === 'percent') {
    discount = Number(
      divHalfUp(BigInt(subtotal) * BigInt(toInt(d.discountValue)), 10000n),
    );
  } else if (d.discountType === 'fixed') {
    discount = toInt(d.discountValue);
  }
  // A discount never exceeds the subtotal and never goes negative.
  discount = Math.max(0, Math.min(discount, Math.max(0, subtotal)));

  const taxable = subtotal - discount;
  const tax = Number(divHalfUp(BigInt(taxable) * BigInt(toInt(d.taxBps)), 10000n));

  return { subtotal, discount, tax, total: taxable + tax };
}

/** Convert minor units to the base currency: minor × rateScaled / 1e6, half-up. */
export function convertMinor(minor, rateScaled) {
  const product = BigInt(toInt(minor)) * BigInt(toInt(rateScaled));
  return Number(divHalfUp(product, 1000000n));
}
