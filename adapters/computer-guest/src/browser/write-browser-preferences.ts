import { join } from 'node:path';
import { z } from 'zod';
import type { TerminalAccount } from '../shell/terminal-account.ts';

// Turns the password manager, autofill, translation and tab restore off in the profile's
// preferences file, and keeps every other preference the file holds. The browser's own account
// reads and writes it, because a file of root's would stop the browser from keeping a cookie.
export async function writeBrowserPreferences(
  profile: string,
  account: TerminalAccount,
): Promise<void> {
  const path = join(profile, 'Default', 'Preferences');
  const read = Bun.spawnSync(account.wrap(['cat', '--', path]));
  const held = parsePreferences(read.stdout.toString());
  const text = JSON.stringify(buildOffPreferences(held));

  const write = Bun.spawn(
    account.wrap(['sh', '-c', 'mkdir -p "$(dirname "$1")" && cat > "$1"', 'sh', path]),
    { stdin: Buffer.from(text), stdout: 'ignore', stderr: 'ignore' },
  );

  const exitCode = await write.exited;

  if (exitCode !== 0) {
    throw new Error('the preferences of the browser could not be written');
  }
}

const preferencesSchema = z.record(z.string(), z.unknown());

// A file that can't be read starts over.
function parsePreferences(text: string): Record<string, unknown> {
  try {
    return preferencesSchema.parse(JSON.parse(text));
  } catch {
    return {};
  }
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
