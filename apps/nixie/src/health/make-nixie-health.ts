import { createHealth, createWorkCheck } from '@heynixie/health';
import type { HealthOptions } from '@heynixie/health';
import type { KernelPorts } from '@heynixie/kernel';
import { THREAD_SUBJECT_TYPE } from '@heynixie/threads';
import { toExactOptional } from '@zgeoff/std';
import { HEALTH_PAGES } from '../start/constants.ts';
import { makeNoticeLinkRead } from '../start/make-notice-link-read.ts';
import type { NixieParts } from '../start/types.ts';

interface NixieHealthParts extends Pick<HealthOptions, 'checks' | 'onIssuesChanged'> {
  // The clock of nixie, and the checks that a test adds, which come first.
  readonly parts: Pick<NixieParts, 'checks' | 'clock'>;
  readonly readStatus: KernelPorts['readStatus'];

  readonly ordinary: Parameters<typeof makeNoticeLinkRead>[0];
  readonly calls: { readonly readCallParent: Parameters<typeof makeNoticeLinkRead>[1] };
}

// The health of nixie: the checks given and the one of background work, with the page of each. It also
// answers the page that a notice about some subjects opens.
export function makeNixieHealth(given: NixieHealthParts) {
  const readLink = makeNoticeLinkRead(given.ordinary, (wired, threadID) =>
    given.calls.readCallParent(wired, threadID),
  );

  const health = createHealth({
    checks: [...(given.parts.checks ?? []), ...given.checks, createWorkCheck(given.readStatus)],
    clock: given.parts.clock,
    pages: HEALTH_PAGES,
    ...toExactOptional({ onIssuesChanged: given.onIssuesChanged }),
    readThreadLink: (wired, threadID) =>
      readLink(wired, [{ type: THREAD_SUBJECT_TYPE, id: threadID }]),
  });

  return { ...health, readLink };
}
