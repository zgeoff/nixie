import { createHealth, createWorkCheck } from '@heynixie/health';
import type { HealthOptions } from '@heynixie/health';
import type { KernelPorts, SubjectRef, WiredRead } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { HEALTH_PAGES } from '../start/constants.ts';
import type { NixieParts } from '../start/types.ts';

interface NixieHealthParts extends Pick<HealthOptions, 'checks'> {
  // The clock of nixie, and the checks that a test adds, which come first.
  readonly parts: Pick<NixieParts, 'checks' | 'clock'>;
  readonly readStatus: KernelPorts['readStatus'];

  // The page that a notice about the subjects opens.
  readonly readLink: (wired: WiredRead, subjects: readonly SubjectRef[]) => Promise<string>;
}

// The health of nixie: the checks given and the one of background work, with the page of each.
export function buildNixieHealth(given: NixieHealthParts) {
  return createHealth({
    checks: [...(given.parts.checks ?? []), ...given.checks, createWorkCheck(given.readStatus)],
    clock: given.parts.clock,
    pages: HEALTH_PAGES,
    readThreadLink: (wired, threadID) =>
      given.readLink(wired, [{ type: THREAD_SUBJECT_TYPE, id: threadID }]),
  });
}
