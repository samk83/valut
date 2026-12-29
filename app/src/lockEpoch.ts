// Counts locks, so a long job that started before a lock (an import) knows it must stop.
let epoch = 0;

/** Called by App.tsx each time the vault locks. */
export function noteLocked() {
  epoch += 1;
}

export function lockEpoch(): number {
  return epoch;
}
