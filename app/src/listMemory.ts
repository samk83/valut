import type { VaultItem } from '../modules/vault-core';

// What the lists need to look the same after Back from a photo: how far each was scrolled, and
// the items already read. In memory only, and forgotten on every lock.
const offsets = new Map<string, number>();
let items: VaultItem[] = [];

export const keptOffset = (list: string): number => offsets.get(list) ?? 0;

export function keepOffset(list: string, y: number) {
  offsets.set(list, Math.max(0, y));
}

/** Leaving a gallery or album for Home: the next visit starts at the top. */
export function forgetOffsets() {
  offsets.clear();
}

export const keptItems = (): VaultItem[] => items;

export function keepItems(list: VaultItem[]) {
  items = list;
}

/** A destroyed item must not flash up again from memory. */
export function forgetItem(id: string) {
  items = items.filter((i) => i.id !== id);
}

export function resetListMemory() {
  offsets.clear();
  items = [];
}

/** The row to start a grid at, so [offset] is on screen from the first frame. */
export function startRow(offset: number, padTop: number, rowHeight: number, rows: number): number | undefined {
  if (offset <= 0 || rows <= 0 || rowHeight <= 0) return undefined;
  const row = Math.min(rows - 1, Math.max(0, Math.floor((offset - padTop) / rowHeight)));
  return row > 0 ? row : undefined;
}
