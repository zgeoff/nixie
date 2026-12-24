import type { AgentSurface, QuotingText, ReadTriggers, SurfaceHost } from '@heynixie/agent';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import type { Log, WiredRead } from '@heynixie/kernel';
import { renderHeld } from '@heynixie/rules';
import type { createScripts } from '@heynixie/script-surface';
import type { skills } from '@heynixie/skills';
import { createToolSurface } from '@heynixie/tool-surface';
import { STARTS_LOADED } from './constants.ts';
import { TOOL_WORDING } from './tool-wording.ts';

export interface SurfaceBuilderNeeds {
  readonly skilling: Pick<ReturnType<typeof skills>, 'gate' | 'listShownItems'>;

  // Adds what the model runs scripts with, when they have a place to run.
  readonly scripting: Pick<ReturnType<typeof createScripts>, 'addTo'>;
  readonly ownerName: string;
  readonly readTriggers: ReadTriggers;

  // The name of the task that a thread works for, or null for any other thread.
  readonly readTaskName: (wired: WiredRead, threadID: string) => Promise<QuotingText | null>;
  readonly log: Log;
}

// Builds what a thread reads and does through: its tools, with each trigger the thread may wait for,
// and each message in words.
export function makeSurfaceBuilder(
  needs: SurfaceBuilderNeeds,
): (host: SurfaceHost) => AgentSurface {
  return (host) => {
    const tools = createToolSurface(host, {
      gate: needs.skilling.gate,
      startsLoaded: STARTS_LOADED,
      tools: TOOL_WORDING,
      threadNames: async (wired, threadID) => {
        if (threadID === CONVERSATION_THREAD_ID) {
          return { other: 'the conversation', sources: [] };
        }

        const taskName = await needs.readTaskName(wired, threadID);

        if (taskName !== null) {
          return { other: `"${taskName.text}"`, sources: taskName.sources };
        }

        const shortID = await host.shortIDs.readShortID(
          { type: 'threads.thread', id: threadID },
          wired,
        );

        return { other: shortID ?? threadID, sources: [] };
      },
      wordRuling: renderHeld,
      ownerName: needs.ownerName,
      triggers: needs.readTriggers,
      listShownItems: needs.skilling.listShownItems,
      log: needs.log,
    });

    return needs.scripting.addTo(tools, { host, gate: needs.skilling.gate });
  };
}
