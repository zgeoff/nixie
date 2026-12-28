import type {
  ThreadFileInfo,
  ThreadMessage,
  ToolOutcome,
  ToolSpec,
  ToolUse,
  WordingOptions,
} from '@heynixie/agent';
import { createSurfaceHost, openSurfaces } from '@heynixie/agent/test-utils';
import type { ActionResult, Listing, ShortIDs, SubjectRef } from '@heynixie/kernel';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { renderHeld } from '@heynixie/rules';
import type { Message } from '@heynixie/threads';
import { buildRegularSurface } from '../list-nixie-surfaces.ts';

const FILES: Readonly<Record<string, ThreadFileInfo>> = {
  'file-1': { name: 'a "bed".png', mediaType: 'image/png', bytes: 8 },
};

const SHORT_IDS: Readonly<Record<string, SubjectRef>> = {
  bed_4k2a: { type: 'garden.bed', id: 'bed-1' },
  fle_7q3z: { type: 'files.file', id: 'file-1' },
  fle_2b6c: { type: 'files.file', id: 'file-gone' },
  act_p2m4: { type: 'kernel.action', id: 'action-1' },
  msg_9x4w: { type: 'threads.message', id: 'message-1' },
  thr_5n8v: { type: 'threads.thread', id: 'tasks/1' },
};

const THREAD_NAMES: Readonly<Record<string, string>> = {
  conversation: 'the conversation',
  'tasks/1': '"Water the beans"',
};

export interface WordsReader {
  readonly threadID: string;

  // The operation behind a late result, or null once it has gone.
  readonly listing: Listing | null;
}

// The words of the standard distribution, over one tool whose result the caller gives.
export async function startModelWords(listing: Listing) {
  const testHost = await startTestHost({ features: [] });

  const shortIDs: ShortIDs = {
    resolve: (shortID) => Promise.resolve(SHORT_IDS[shortID] ?? null),
    readShortID: (subject) =>
      Promise.resolve(
        Object.entries(SHORT_IDS).find(
          ([, known]) => known.type === subject.type && known.id === subject.id,
        )?.[0] ?? null,
      ),
  };

  const host = createSurfaceHost({
    host: { shortIDs, readPorts: testHost.host.readPorts },
    zone: 'Australia/Sydney',
    files: {
      subjectType: 'files.file',
      readInfo: (_threadID, fileID) => Promise.resolve(FILES[fileID] ?? null),
    },
    nowMs: Date.parse('2027-06-01T09:00Z'),
  });

  const wording: WordingOptions = {
    readThreadNames: (_wired, threadID) =>
      Promise.resolve({ other: THREAD_NAMES[threadID] ?? threadID }),
    wordRuling: renderHeld,
    ownerName: 'your human',
    triggers: () =>
      Promise.resolve([
        {
          on: 'time.at',
          description: 'Fires once at a time.',
          match: { type: 'object', properties: { at: { type: 'number', field: 'time' } } },
        },
      ]),
  };

  const surface = openSurfaces(host, { ...wording, startsLoaded: 'all' }, [buildRegularSurface()]);

  const openTools = (result: ActionResult) =>
    surface.forStep({
      thread: { id: 'conversation', run: null, openedAtMs: 0 },
      stopped: new AbortController().signal,
      capability: {
        actor: { id: 'assistant', label: 'Assistant' },
        cause: [],
        onlyUses: [],
        listOffered: () => Promise.resolve([listing]),
        findListing: (name) => (name === listing.toolName ? listing : null),
      },
      act: () => Promise.resolve(result),
      findAction: () => Promise.resolve(null),
    });

  return {
    readTools: async (): Promise<readonly ToolSpec[]> => {
      const tools = openTools({ kind: 'stopped', hasBegun: false });

      const list = await testHost.host.readPorts((wired) =>
        tools.readTools({ wired, canLoad: false, carried: [] }),
      );

      return list.loaded;
    },
    runTool: (use: ToolUse, result: ActionResult): Promise<ToolOutcome> =>
      openTools(result).use(use),
    wordMessage: (message: Message, reader: WordsReader): Promise<ThreadMessage> =>
      testHost.host.readPorts((wired) =>
        surface.wordMessage(wired, message, {
          threadID: reader.threadID,
          findListing: () => reader.listing,
        }),
      ),
  };
}
