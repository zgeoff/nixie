import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

const preferencesSchema = z.record(z.string(), z.unknown());

// Turns the password manager and autofill off in the profile's preferences file, marks the last
// exit clean, and keeps every other preference the file holds. A file that cannot be read starts
// over.
export async function writeBrowserPreferences(profile: string): Promise<void> {
  const folder = join(profile, 'Default');
  const path = join(folder, 'Preferences');

  await mkdir(folder, { recursive: true });

  const held = await readFile(path, 'utf8')
    .then((text) => preferencesSchema.parse(JSON.parse(text)))
    .catch(() => ({}));

  await writeFile(path, JSON.stringify(buildOffPreferences(held)));
}

// What the profile never does: offer to save a password or a card, fill a field of its own accord,
// or offer to restore pages after the computer stops Chromium without closing it. The vault is the
// only place a secret lives, and the server fills it.
const offPreferences = {
  credentials_enable_service: false,
  credentials_enable_autosignin: false,
  profile: {
    password_manager_enabled: false,
    password_manager_leak_detection: false,
    exit_type: 'Normal',
    exited_cleanly: true,
  },
  autofill: { profile_enabled: false, credit_card_enabled: false },
  payments: { can_make_payment_enabled: false },
};

function buildOffPreferences(held: Record<string, unknown>): Record<string, unknown> {
  const kept = Object.entries(held).filter(([name]) => !(name in offPreferences));

  const turnedOff = Object.entries(offPreferences).map(([name, off]): [string, unknown] => [
    name,
    buildOffSection(held[name], off),
  ]);

  return Object.fromEntries([...kept, ...turnedOff]);
}

function buildOffSection(held: unknown, off: unknown): unknown {
  const heldSection = preferencesSchema.safeParse(held);
  const offSection = preferencesSchema.safeParse(off);

  return heldSection.success && offSection.success
    ? { ...heldSection.data, ...offSection.data }
    : off;
}
