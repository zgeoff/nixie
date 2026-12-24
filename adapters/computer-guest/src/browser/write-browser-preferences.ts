import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';

const preferencesSchema = z.record(z.string(), z.unknown());

// Turns the password manager, autofill, translation and tab restore off in the profile's
// preferences file, and keeps every other preference the file holds. A file that cannot be read
// starts over.
export async function writeBrowserPreferences(profile: string): Promise<void> {
  const folder = join(profile, 'Default');
  const path = join(folder, 'Preferences');

  await mkdir(folder, { recursive: true });

  const held = await readFile(path, 'utf8')
    .then((text) => preferencesSchema.parse(JSON.parse(text)))
    .catch(() => ({}));

  await writeFile(path, JSON.stringify(buildOffPreferences(held)));
}

// What the profile never does: offer to save a password or a card, or fill a field of its own
// accord. The vault is the only place a secret lives, and the server fills it.
const OFF_PREFERENCES = {
  credentials_enable_service: false,
  credentials_enable_autosignin: false,
  profile: { password_manager_enabled: false, password_manager_leak_detection: false },
  autofill: { profile_enabled: false, credit_card_enabled: false },
  payments: { can_make_payment_enabled: false },

  // the offer to translate a page covers its top right corner
  translate: { enabled: false },

  // 5 opens a new tab: a restored tab would load before the route handler scans its requests
  session: { restore_on_startup: 5 },
};

function buildOffPreferences(held: Record<string, unknown>): Record<string, unknown> {
  const kept = Object.entries(held).filter(([name]) => !(name in OFF_PREFERENCES));

  const turnedOff = Object.entries(OFF_PREFERENCES).map(([name, off]): [string, unknown] => [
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
