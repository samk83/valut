// Preview-only stand-in for the native vault, used where the native module is absent
// (iPhone, Expo Go). NOTHING IS ENCRYPTED: items are kept in memory as plain file URIs and
// the PIN only lives until the app is closed. It exists so the screens can be tried out.
import type { IncomingAlbums, ItemKind, PinCheck, PinResult, VaultItem, VaultStatus } from './VaultCoreModule';

// Same rule as the real vault: wrong attempts never erase; after 3 each try waits longer.
const FREE_ATTEMPTS = 3;
const delayMs = (f: number) => (f < 3 ? 0 : f === 3 ? 60_000 : f === 4 ? 300_000 : f === 5 ? 900_000 : 3_600_000);
let lastAttemptAt = 0;
const lockedFor = () => Math.max(0, delayMs(failures) - (Date.now() - lastAttemptAt));
const COMMON = new Set(['1234', '1111', '0000', '1212', '7777', '1004', '2000', '4444', '2222', '6969', '9999', '4321', '2580']);

let pinHash: string | null = null;
let failures = 0;
let unlocked = false;
let items: (VaultItem & { uri: string })[] = [];
let albums: string | null = null;
// Bumped by lock(); a create/unlock that was waiting when the vault locked must not succeed.
let lockGeneration = 0;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function checkPin(pin: string): PinCheck {
  const digits = /^[0-9]*$/.test(pin);
  let rejection: PinCheck['rejection'] = null;
  if (pin.length < 4) rejection = 'TOO_SHORT';
  else if (pin.length > 32) rejection = 'TOO_LONG';
  else if (!digits) rejection = 'NOT_DIGITS';
  else if ([...pin].every((c) => c === pin[0])) rejection = 'REPEATED';
  else if ([1, -1].some((d) => [...pin].every((c, i) => i === 0 || +c - +pin[i - 1] === d))) rejection = 'SEQUENTIAL';
  else if (COMMON.has(pin)) rejection = 'COMMON';
  const n = pin.length;
  const strength = n >= 10 ? 'FORTRESS' : n >= 8 ? 'STRONG' : n >= 6 ? 'FAIR' : 'WEAK';
  return { rejection, strength };
}

function requireUnlocked() {
  if (!unlocked) throw new Error('Vault is locked');
}

async function check(pin: string): Promise<PinResult> {
  const gen = lockGeneration;
  await wait(900);
  if (gen !== lockGeneration) return { ok: false, error: 'INTERRUPTED' };
  if (pinHash === null) return { ok: false, error: 'DESTROYED' };
  if (pin.length < 4) return { ok: false, error: 'INCOMPLETE' };
  if (lockedFor() > 0) return { ok: false, error: 'LOCKED_OUT', waitMs: lockedFor() };
  lastAttemptAt = Date.now();
  if (pin === pinHash) {
    failures = 0;
    return { ok: true };
  }
  failures++;
  return { ok: false, error: 'WRONG_PIN', remaining: Math.max(0, FREE_ATTEMPTS - failures), waitMs: delayMs(failures) };
}

export const DemoVault = {
  isDemo: true as const,
  async status(): Promise<VaultStatus> {
    return { exists: pinHash !== null, unlocked, remainingAttempts: Math.max(0, FREE_ATTEMPTS - failures), lockedForMs: lockedFor(), hardware: 'Preview (no encryption)', strongBoxAvailable: false };
  },
  checkPin,
  async create(pin: string): Promise<PinResult> {
    const gen = lockGeneration;
    await wait(600);
    if (gen !== lockGeneration) return { ok: false, error: 'INTERRUPTED' };
    if (pinHash !== null) return { ok: false, error: 'EXISTS' };
    const c = checkPin(pin);
    if (c.rejection) return { ok: false, error: 'WEAK_PIN', reason: c.rejection };
    pinHash = pin;
    failures = 0;
    unlocked = true;
    items = [];
    return { ok: true };
  },
  async unlock(pin: string): Promise<PinResult> {
    const r = await check(pin);
    if (r.ok) unlocked = true;
    return r;
  },
  verifyPin: check,
  async changePin(current: string, next: string): Promise<PinResult> {
    const c = checkPin(next);
    if (c.rejection) return { ok: false, error: 'WEAK_PIN', reason: c.rejection };
    const r = await check(current);
    if (r.ok) pinHash = next;
    return r;
  },
  lock() {
    lockGeneration++;
    unlocked = false;
  },
  async list(): Promise<VaultItem[]> {
    requireUnlocked();
    return items.map(({ uri: _uri, ...i }) => i);
  },
  async importUri(uri: string, kind: ItemKind, mimeType: string, _deleteSourceFile: boolean) {
    requireUnlocked();
    await wait(300);
    const id = Math.random().toString(16).slice(2) + Date.now().toString(16);
    items.unshift({ id, kind, mimeType, createdAt: Date.now(), addedAt: Date.now(), size: 0, uri });
    // The preview keeps nothing once the app closes, so it never lets an original be deleted.
    return { id, safeToDeleteOriginal: false };
  },
  async recoverPending() {
    return { saved: 0, waiting: 0 };
  },
  async importCapture(uri: string, kind: ItemKind) {
    await DemoVault.importUri(uri, kind, kind === 'VIDEO' ? 'video/mp4' : 'image/jpeg', false);
    return { saved: true, waiting: 0 };
  },
  uriOf(id: string) {
    requireUnlocked();
    const item = items.find((i) => i.id === id);
    if (!item) throw new Error('Not found');
    return item.uri;
  },
  async delete(id: string) {
    requireUnlocked();
    items = items.filter((i) => i.id !== id);
  },
  async readAlbums(): Promise<string | null> {
    requireUnlocked();
    return albums;
  },
  async writeAlbums(json: string) {
    requireUnlocked();
    albums = json;
  },
  async incomingAlbums(): Promise<IncomingAlbums[]> {
    return [];
  },
  async clearIncomingAlbums(_names: string[]) {},
  async receivedMap(): Promise<Record<string, string>> {
    return {};
  },
  async destroy() {
    albums = null;
    unlocked = false;
    pinHash = null;
    failures = 0;
    items = [];
  },
};
