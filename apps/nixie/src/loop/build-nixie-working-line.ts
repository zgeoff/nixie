import type { AgentReads, WriteUpdate } from '@heynixie/agent';
import type { KernelPorts } from '@heynixie/kernel';
import { WORKING_LINE_NAME, createWorkingLine } from '@heynixie/working-line';
import type { WorkingLineOptions } from '@heynixie/working-line';
import type { NixieParts } from '../start/types.ts';
import { makePreviewWriter } from './make-preview-writer.ts';

export interface NixieWorkingLineNeeds {
  readonly readToolUses: AgentReads['readToolUses'];
  readonly readWaitingQuestions: KernelPorts['readWaitingQuestions'];
  readonly readPersona: WorkingLineOptions['readPersona'];
}

// For a start that serves no browser.
const NO_PAGES: NonNullable<NixieParts['live']> = {
  watchers: { read: () => 0, subscribe: () => () => {} },
  previewsFor: () => () => {},
  readLastShownAtMs: () => null,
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
    readWaitingQuestions: needs.readWaitingQuestions,
    readPersona: needs.readPersona,
    watchers: live.watchers,
    writeLine: live.previewsFor(WORKING_LINE_NAME),
  });

  const onUpdate: WriteUpdate = (update) => {
    writePreview(update);

    line.noteUpdate(update);
  };

  return { feature: line.feature, onUpdate };
}
