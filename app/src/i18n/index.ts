import { getLocales } from 'expo-localization';

import ar from './ar';
import de from './de';
import en from './en';
import es from './es';
import fr from './fr';
import hi from './hi';
import id from './id';
import it from './it';
import ja from './ja';
import ko from './ko';
import nl from './nl';
import { pluralCategory, pluralForm, type PluralForms } from './plural';
import pt from './pt';
import ru from './ru';
import tr from './tr';
import zh from './zh';

export type Key = keyof typeof en;
/** A language pack: every English key, each a string or (where English has one) a plural entry. */
export type Pack = { [K in Key]: (typeof en)[K] extends string ? string : PluralForms };

// The top 10 countries by smartphone users (China, India, USA, Indonesia, Brazil, Russia,
// Japan, Mexico, Germany, Turkey) plus Korean, and the other languages with their own App Store
// page (French, Italian, Arabic, Dutch). Arabic text runs right to left inside the same left to
// right screens (supportsRTL is off, so the keypad and pattern never mirror). English is the fallback.
export const PACKS: Record<string, Pack> = { en, zh, hi, id, pt, ru, ja, es, de, tr, ko, fr, it, ar, nl };
export const LANGUAGES = Object.keys(PACKS);

/** First of the device's preferred languages that has a pack, else English. Fixed for the session. */
function detect(): string {
  try {
    for (const l of getLocales()) {
      let code = (l.languageCode ?? '').toLowerCase();
      // Android may still report the old code "in" for Indonesian.
      if (code === 'in') code = 'id';
      // Only Simplified Chinese is translated; Traditional Chinese readers get English.
      if (code === 'zh' && isTraditional(l.languageTag, l.regionCode)) continue;
      if (Object.prototype.hasOwnProperty.call(PACKS, code)) return code;
    }
  } catch {}
  return 'en';
}

function isTraditional(tag: string | null | undefined, region: string | null | undefined): boolean {
  const t = (tag ?? '').toLowerCase();
  if (t.includes('hant')) return true;
  if (t.includes('hans')) return false;
  return ['TW', 'HK', 'MO'].includes((region ?? '').toUpperCase());
}

export const lang = detect();
const pack = PACKS[lang];

/**
 * Letter spacing breaks joined Devanagari and Arabic letters, and CSS-style uppercase gets the Turkish
 * dotted I wrong, so those languages get plain labels.
 */
const plainLabels = lang === 'hi' || lang === 'ar' || lang === 'tr';
export const UPPERCASE = plainLabels ? ('none' as const) : ('uppercase' as const);
export const spacing = (n: number) => (lang === 'hi' || lang === 'ar' ? 0 : n);

type Vars = Record<string, string | number>;

const fill = (text: string, vars?: Vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m)) : text);

/** Translated text for [key] with {placeholders} filled in. */
export function t(key: Key, vars?: Vars): string {
  const v = pack[key] ?? en[key];
  return fill(typeof v === 'string' ? v : v.other, vars);
}

/** Plural-aware text: picks the form for [n] and fills {n} plus any other placeholders. */
export function tn(key: Key, n: number, vars?: Vars): string {
  const v = pack[key] ?? en[key];
  const forms: PluralForms = typeof v === 'string' ? { other: v } : v;
  return fill(pluralForm(forms, pluralCategory(n, lang)), { n, ...vars });
}

/** Month name for a date, 0 = January. */
export const month = (index: number) => t('months').split('|')[index] ?? '';
/** Month name on its own, for month headers. */
export const monthStandalone = (index: number) => t('months.standalone').split('|')[index] ?? '';

/**
 * Splits translated text on ** markers: even parts are plain, odd parts are emphasised.
 * "a **b** c" -> [{text:'a ',strong:false},{text:'b',strong:true},{text:' c',strong:false}]
 */
export function rich(text: string): { text: string; strong: boolean }[] {
  return text.split('**').map((part, i) => ({ text: part, strong: i % 2 === 1 })).filter((p) => p.text.length > 0);
}
