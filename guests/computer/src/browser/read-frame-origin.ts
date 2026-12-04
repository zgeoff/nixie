import type { ComputerReply } from '@heynixie/wire/computer';
import { toOrigin } from './read-frame-fields';
import type { Tab } from './types';

// The live origin and address of the tab's top frame, with no page text
export function readFrameOrigin(tab: Tab): ComputerReply {
  const url = tab.page.url();

  return { kind: 'origin', ok: true, origin: toOrigin(url), url };
}
