import type { ComputerReply } from '@heynixie/wire/computer';
import { fillRoles } from '@heynixie/wire/computer';
import { pickFieldRoles } from './pick-field-roles';
import { readFrameFields, toOrigin } from './read-frame-fields';
import { takePageDump } from './take-page-dump';
import type { Tab } from './types';

// Every control and frame a sign-in would look at, the role it would give each and why it skips the
// rest. It fills nothing and reads no value. A dump comes with it when the request asks.
export async function inspectTab(tab: Tab, isDump: boolean): Promise<ComputerReply> {
  const url = tab.page.url();

  const picked = pickFieldRoles({
    url,
    topOrigin: toOrigin(url),
    frames: await readFrameFields(tab.page),
    roles: fillRoles,
    submit: null,
  });

  return {
    kind: 'inspected',
    ok: true,
    report: picked.report,
    dump: isDump ? await takePageDump(tab, picked.report) : null,
  };
}
