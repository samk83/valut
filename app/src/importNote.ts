import { File, Paths } from 'expo-file-system';

import { ImportNote, parseImportNote } from './importNoteRule';

// Written while an import runs and removed when it ends. If the app locks or is closed in
// between, the note is still there at the next unlock and Home says how many were saved.
const noteFile = () => new File(Paths.document, 'import-progress');

export function readImportNote(): ImportNote | null {
  try {
    const f = noteFile();
    return parseImportNote(f.exists ? f.textSync() : null);
  } catch {
    return null;
  }
}

export function saveImportNote(n: ImportNote) {
  try {
    const f = noteFile();
    if (!f.exists) f.create();
    f.write(JSON.stringify(n));
  } catch {}
}

export function clearImportNote() {
  try {
    const f = noteFile();
    if (f.exists) f.delete();
  } catch {}
}
