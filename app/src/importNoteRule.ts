// Pure rules for the "import stopped early" note, kept free of imports so Node can test them.

/** How far the last import got. Only counts: no names, dates or ids of any photo. */
export type ImportNote = { total: number; done: number };

const count = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** The saved note, or null when there is none, it is unreadable, or that import was complete. */
export function parseImportNote(text: string | null): ImportNote | null {
  if (!text) return null;
  try {
    const v = JSON.parse(text) as Partial<ImportNote> | null;
    if (!v || !count(v.total) || !count(v.done) || v.done >= v.total) return null;
    return { total: v.total, done: v.done };
  } catch {
    return null;
  }
}
