import { FILES_FOLDER, PROFILE_FOLDER } from '@heynixie/computer-wire';
import { copyFolder } from '@heynixie/sandbox';
import type { Guest } from '@heynixie/sandbox';
import { connectGuest } from './connect-guest.ts';
import type { DesktopPlan } from './open-desktop.ts';
import { startTimeLimit } from './start-time-limit.ts';

type GuestPlan = Pick<DesktopPlan, 'locale' | 'pageChecks' | 'sleep' | 'timeZone'>;

// What Chromium builds again by itself, from the profile's root.
const PROFILE_CACHES = [
  'Default/Cache',
  'Default/Code Cache',
  'Default/GPUCache',
  'Default/DawnWebGPUCache',
  'Default/DawnGraphiteCache',
] as const;

// Brings the browser's profile and the files to a new version of the desktop. It ends a guest that
// still runs first, so the browser writes down its sign-ins and changes nothing during the copy.
export async function copyDesktop(plan: GuestPlan, from: Guest, to: Guest): Promise<void> {
  await endGuest(plan, from);

  await copyFolder(
    { from, source: PROFILE_FOLDER, to, target: PROFILE_FOLDER },
    { skipped: PROFILE_CACHES },
  );

  await copyFolder({ from, source: FILES_FOLDER, to, target: FILES_FOLDER });
}

const END_LIMIT_MS = 30_000;

// A guest leaves the nixie it worked for as another one says hello.
const MOVER = 'move';

async function endGuest(plan: GuestPlan, from: Pick<Guest, 'spawn'>): Promise<void> {
  using limit = startTimeLimit(plan.sleep, END_LIMIT_MS);

  const signal = limit.signal;

  const guest = await connectGuest(from, {
    hello: { nixie: MOVER, timeZone: plan.timeZone(), locale: plan.locale, firstTab: 1 },
    pageChecks: plan.pageChecks,
    signal,
  });

  try {
    await guest.ask({ kind: 'end' }, { signal });
  } finally {
    await guest.close();
  }
}
