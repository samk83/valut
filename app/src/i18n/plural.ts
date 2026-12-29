// Plural rules (CLDR, whole numbers only). Pure, so it can be unit tested.

export type PluralForms = { one?: string; two?: string; few?: string; many?: string; other: string };
export type PluralCategory = 'one' | 'two' | 'few' | 'many' | 'other';

export function pluralCategory(n: number, language: string): PluralCategory {
  const abs = Math.abs(Math.trunc(n));
  const m10 = abs % 10;
  const m100 = abs % 100;
  switch (language) {
    case 'ru':
      if (m10 === 1 && m100 !== 11) return 'one';
      if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 'few';
      return 'many';
    case 'ar':
      if (abs === 1) return 'one';
      if (abs === 2) return 'two';
      if (m100 >= 3 && m100 <= 10) return 'few';
      if (m100 >= 11) return 'many';
      return 'other';
    case 'hi':
    case 'pt': // Brazilian Portuguese
    case 'fr':
      return abs <= 1 ? 'one' : 'other';
    case 'zh':
    case 'ja':
    case 'ko':
    case 'id':
      return 'other';
    default:
      return abs === 1 ? 'one' : 'other';
  }
}

/** The form for [cat], or the closest one the pack has. */
export function pluralForm(forms: PluralForms, cat: PluralCategory): string {
  return forms[cat] ?? (cat === 'few' ? forms.many ?? forms.other : forms.other);
}
