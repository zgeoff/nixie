import type { Clock } from '@heynixie/clock';
import type { MemoryToolStore } from '@heynixie/memory';
import { buildMemoryTools } from '@heynixie/memory';
import type { NotebookToolStore } from '@heynixie/notebook';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { buildProposalsPendingTool } from '../proposal/build-proposals-pending-tool';
import { buildProposalsWithdrawTool } from '../proposal/build-proposals-withdraw-tool';
import type { ProposalsToolDeps } from '../proposal/types';

export interface ConversationMemory {
  readonly readLinkedNotes?: NotebookToolStore['readLinkedNotes'];
  readonly readStore: () => MemoryToolStore | null;
  readonly clock: Pick<Clock, 'now'>;
  readonly ownerName: string;
  readonly defaultZone: string;

  // the tools that list and withdraw the proposals of every family
  readonly proposals: ProposalsToolDeps;
}

export function buildConversationMemoryTools(
  memory: ConversationMemory,
): readonly ToolDefinition[] {
  const requireStore = (): MemoryToolStore => {
    const store = memory.readStore();

    if (store === null) {
      throw new Error('a tool call ran before the memory store started');
    }

    return store;
  };

  const memoryTools = buildMemoryTools(
    {
      recall: (request) => requireStore().recall(request),
      readTopicLines: (request) => requireStore().readTopicLines(request),
      readTopicCounts: (request) => requireStore().readTopicCounts(request),
      readUsage: (beforeSequence) => requireStore().readUsage(beforeSequence),
      readSavedTimes: (itemIDs) => requireStore().readSavedTimes(itemIDs),
      readUsageList: (request) => requireStore().readUsageList(request),
      readItemIDMap: (ids) => requireStore().readItemIDMap(ids),
      readShortIDs: (itemIDs) => requireStore().readShortIDs(itemIDs),
      writes: {
        remember: (request) => requireStore().writes.remember(request),
        editLabels: (request) => requireStore().writes.editLabels(request),
        retire: (request) => requireStore().writes.retire(request),
        pin: (request) => requireStore().writes.pin(request),
        unpin: (request) => requireStore().writes.unpin(request),
        readItemSubject: (itemID) => requireStore().writes.readItemSubject(itemID),
        readCitedSources: (eventIDs) => requireStore().writes.readCitedSources(eventIDs),
        readItemSources: (itemIDs) => requireStore().writes.readItemSources(itemIDs),
        readItemLabels: (itemID) => requireStore().writes.readItemLabels(itemID),
        readTopics: (excludedItemID) => requireStore().writes.readTopics(excludedItemID),
        retopic: (request) => requireStore().writes.retopic(request),
        readRetopicPlan: (source, target) => requireStore().writes.readRetopicPlan(source, target),
        readRetopicShown: (callSequence) => requireStore().writes.readRetopicShown(callSequence),
        removeRetopicCardOfForgotten: (callSequence, itemIDs) =>
          requireStore().writes.removeRetopicCardOfForgotten(callSequence, itemIDs),
        writeFoldOrder: (request) => requireStore().writes.writeFoldOrder(request),
      },
      moments: {
        keep: (request) => requireStore().moments.keep(request),
        edit: (request) => requireStore().moments.edit(request),
        link: (request) => requireStore().moments.link(request),
        retire: (request) => requireStore().moments.retire(request),
        read: (request) => requireStore().moments.read(request),
        readMatches: (query) => requireStore().moments.readMatches(query),
        readWeekCount: (at) => requireStore().moments.readWeekCount(at),
        readLinks: (itemIDs) => requireStore().moments.readLinks(itemIDs),
      },
    },
    {
      clock: memory.clock,
      ...(memory.readLinkedNotes === undefined ? {} : { readLinkedNotes: memory.readLinkedNotes }),
      ownerName: memory.ownerName,
      defaultZone: memory.defaultZone,
    },
  );

  return [
    ...memoryTools,
    buildProposalsPendingTool(memory.proposals),
    buildProposalsWithdrawTool(memory.proposals),
  ];
}
