import type { ComputerReply, ComputerRequest } from '@heynixie/wire/computer';
import { fillRoles } from '@heynixie/wire/computer';
import { pickCardRoles } from './pick-card-roles';
import { pickFieldRoles } from './pick-field-roles';
import { probeCardHeld } from './probe-card-held';
import { readFrameFields, toOrigin } from './read-frame-fields';
import { readPageDump } from './read-page-dump';
import type { Tab } from './types';

type InspectRequest = Extract<ComputerRequest, { op: 'inspect' }>;

// Every control and frame a sign-in or a card fill would look at, the role it would give each and
// why it skips the rest. It fills nothing and reads no value. A dump comes with it when the request
// asks, and a card look or a tab that holds a filled card gets none of the screenshot.
export async function inspectTab(tab: Tab, look: InspectRequest): Promise<ComputerReply> {
  const url = tab.page.url();

  const frames = await readFrameFields(tab.page);

  const picked =
    look.kind === 'card'
      ? pickCardRoles({
          url,
          topOrigin: toOrigin(url),
          frameOrigins: look.frameOrigins,
          frames,
        })
      : pickFieldRoles({ url, topOrigin: toOrigin(url), frames, roles: fillRoles, submit: null });

  const isShot = look.kind !== 'card' && !(await probeCardHeld(tab));

  return {
    kind: 'inspected',
    ok: true,
    report: picked.report,
    dump: look.isDump ? await readPageDump(tab, picked.report, { isShot }) : null,
  };
}
