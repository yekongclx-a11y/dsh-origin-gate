// Finds the places money or mail can go: email addresses, IBANs, card numbers, wallets.

const INVISIBLE = /[\u00AD\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

/** Undo full-width forms and invisible characters so disguised text compares equal. */
export const normalize = (text) => String(text).normalize('NFKC').replace(INVISIBLE, '').replace(/%40/g, '@');

// Any letter except CJK: Chinese text often touches an address with no space,
// while look-alike letters (Cyrillic etc.) must stay part of it.
const CH = '(?:(?![\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}])[\\p{L}\\p{N}])';
// Every repeat is bounded so that long junk text cannot make matching quadratic.
const LABEL = `${CH}(?:${CH}|-){0,62}`;
const EMAIL = new RegExp(`(?:${CH}|[._%+\\-]){1,64}@${LABEL}(?:\\.${LABEL}){1,8}`, 'gu');

const IBAN_LENGTH = {
  AD: 24, AE: 23, AT: 20, BE: 16, BG: 22, CH: 21, CY: 28, CZ: 24, DE: 22, DK: 18, EE: 20, ES: 24,
  FI: 18, FR: 27, GB: 22, GR: 27, HR: 21, HU: 28, IE: 22, IL: 23, IS: 26, IT: 27, LI: 21, LT: 20,
  LU: 20, LV: 21, MC: 27, MT: 31, NL: 18, NO: 15, PL: 28, PT: 25, RO: 24, SA: 24, SE: 24, SI: 19,
  SK: 24, SM: 27, TR: 26, UA: 29, AL: 28, AZ: 28, BA: 20, BH: 22, BR: 29, BY: 28, CR: 22, DO: 28,
  EG: 29, FO: 18, GE: 22, GI: 23, GL: 18, GT: 28, IQ: 23, JO: 30, KW: 30, KZ: 20, LB: 28, LC: 32,
  MD: 24, ME: 22, MK: 19, MU: 30, PK: 24, PS: 29, QA: 29, RS: 22, SC: 31, ST: 25, SV: 28, TN: 24,
  VA: 22, VG: 24, XK: 20,
};
const IBAN = /(?<![A-Z0-9])([A-Z]{2})\d{2}(?:[ -]?[A-Z0-9]){11,30}/g;
const CARD = /(?<![A-Z0-9])\d(?:[ -]?\d){15,18}(?![A-Z0-9])/g;
const WALLET = /(?<![A-Z0-9])(?:0X[0-9A-F]{40}|BC1[0-9A-Z]{25,60})(?![A-Z0-9])/g;

export const flat = (s) => s.replace(/[ -]/g, '');

/** @returns {Map<string, {kind: string, value: string}>} keyed by comparable form */
export function extract(input) {
  const text = normalize(input);
  const found = new Map();
  const add = (kind, value) => found.set(`${kind}:${value}`, { kind, value });

  for (const [m] of text.matchAll(EMAIL)) add('email', m.toLowerCase().replace(/^[.%+-]+/, ''));

  let rest = text.toUpperCase();
  rest = rest.replace(WALLET, (m) => (add('wallet', m), ' | '));
  rest = rest.replace(IBAN, (m, country) => {
    const length = IBAN_LENGTH[country];
    const value = flat(m);
    if (!length || value.length < length) return m;
    add('account', value.slice(0, length));
    return ' | ';
  });
  for (const [m] of rest.matchAll(CARD)) add('account', flat(m));
  return found;
}

/** Every string inside a JSON value, with its path. */
export function* strings(value, path = '') {
  if (typeof value === 'string' || typeof value === 'number') yield [path, String(value)];
  else if (Array.isArray(value)) for (const [i, v] of value.entries()) yield* strings(v, `${path}[${i}]`);
  else if (value && typeof value === 'object') for (const [k, v] of Object.entries(value)) yield* strings(v, path ? `${path}.${k}` : k);
}
