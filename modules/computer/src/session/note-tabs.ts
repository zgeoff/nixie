import type { GuestReply } from '@heynixie/computer-wire';
import type { DesktopRun } from './types.ts';

// Keeps the highest number of a tab that a reply names. A guest that starts later counts on from it,
// so an act on a closed tab never reaches another.
export function noteTabs(run: DesktopRun, reply: GuestReply): void {
  const numbers = collectTabs(reply).map((tab) => Number(tab.slice(1)));

  run.lastTab = Math.max(run.lastTab, ...numbers.filter((number) => Number.isInteger(number)));
}

function collectTabs(reply: GuestReply): readonly string[] {
  return [
    ...('page' in reply && reply.page !== null ? [reply.page.tab] : []),
    ...('front' in reply && reply.front?.kind === 'browser' ? [reply.front.tab] : []),
    ...(reply.kind === 'handed-back' ? reply.tabs.map((tab) => tab.tab) : []),
  ];
}
