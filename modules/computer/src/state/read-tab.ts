import { parseStored } from '@heynixie/kernel';
import type { ReadTx } from '@heynixie/kernel';
import { z } from 'zod';
import { COMPUTER_KINDS } from '../constants.ts';
import type { ComputerScope } from '../types.ts';
import { readControl } from './read-control.ts';
import { readScreenOf, readTabView } from './read-view.ts';
import type { SavedPage } from './read-view.ts';

export interface KnownTab {
  // Where the tab was last seen, or null for a page that is no web page.
  readonly address: string | null;

  // Null for a tab that the user opened while they held the computer.
  readonly view: SavedPage | null;
}

const openTab = z.object({ tab: z.string(), origin: z.string().nullable() });
const handedBack = z.object({ tabs: z.array(openTab) });

// What nixie knows of a tab, or null for one it never saw.
export async function readTab(tx: ReadTx<ComputerScope>, tab: string): Promise<KnownTab | null> {
  const view = await readTabView(tx, tab);
  const control = await readControl(tx);

  const eventID = control?.handed_back_event_id ?? null;

  if (control !== null && eventID !== null && (view === null || view.seq < control.held_seq)) {
    const opened = await tx.readPayload(eventID);

    const tabs =
      opened.kind === 'present'
        ? parseStored(COMPUTER_KINDS.handedBack, handedBack, opened.payload).tabs
        : [];

    const found = tabs.find((candidate) => candidate.tab === tab);

    if (found !== undefined) {
      return { address: found.origin, view };
    }
  }

  // A picture of the screen may have named the tab, with no page read from it since.
  const seen = await readScreenOf(tx, tab);

  if (seen !== null && (view === null || view.seq < seen.seq)) {
    return { address: seen.address, view };
  }

  return view === null ? null : { address: view.address, view };
}
