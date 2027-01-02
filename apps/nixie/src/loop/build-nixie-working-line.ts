import type { AgentReads, WriteUpdate } from '@heynixie/agent';
import type { Feature, KernelPorts } from '@heynixie/kernel';
import { WORKING_LINE_NAME, createWorkingLine } from '@heynixie/working-line';
import type { WorkingLineOptions } from '@heynixie/working-line';
import type { NixieParts } from '../start/types.ts';
import { makePreviewWriter } from './make-preview-writer.ts';
import { pickRunningInput } from './pick-running-input.ts';

export interface NixieWorkingLineNeeds {
  readonly readRequester: NonNullable<WorkingLineOptions['readRequester']>;
  readonly readToolUses: AgentReads['readToolUses'];
  readonly readWaitingQuestions: KernelPorts['readWaitingQuestions'];
  readonly readPersona: WorkingLineOptions['readPersona'];

  // Every feature installed, read at each use, because the line is made before all of them are.
  readonly listFeatures: () => readonly Feature[];
}

// For a start that serves no browser.
const NO_PAGES: NonNullable<NixieParts['live']> = {
  watchers: { read: () => 0, subscribe: () => () => {} },
  previewsFor: () => () => {},
  writeTurnPreview: () => {},
};

// The working line of every thread, and what hears each step of a turn: the open pages, then the line.
export function buildNixieWorkingLine(
  parts: Pick<NixieParts, 'clock' | 'live'>,
  needs: NixieWorkingLineNeeds,
) {
  const live = parts.live ?? NO_PAGES;
  const writePreview = makePreviewWriter(live);

  const line = createWorkingLine({
    clock: parts.clock,
    readToolUses: needs.readToolUses,
    readRequester: needs.readRequester,
    readWaitingQuestions: needs.readWaitingQuestions,
    readPersona: needs.readPersona,
    pickRunningInput: (toolName, input) => pickRunningInput(needs.listFeatures(), toolName, input),
    watchers: live.watchers,
    writeLine: live.previewsFor(WORKING_LINE_NAME),
  });

  const onUpdate: WriteUpdate = (update) => {
    writePreview(update);

    line.noteUpdate(update);
  };

  return { feature: line.feature, onUpdate };
}
