import type { SessionStart } from '../types';
import { isLoopToolSearch } from '../utils/is-loop-tool-search';
import { buildLoopStepError } from './build-loop-step-error';
import type { OpeningDefinitions } from './build-transcript-opened';
import { collectTurnRecords } from './collect-turn-records';
import { isRequestDue } from './is-request-due';
import { pickCompaction } from './pick-compaction';
import { pickCompactionFacts } from './pick-compaction-facts';
import { pickCompactionRefusal } from './pick-compaction-refusal';
import { pickTurnEnd } from './pick-turn-end';
import { pickTurnFacts } from './pick-turn-facts';
import { renderLoopSystemPrompt } from './render-loop-system-prompt';
import { requireImagesWithinLimit } from './require-images-within-limit';
import type { CompactionEnd } from './run-compaction';
import { runCompaction } from './run-compaction';
import { runTurnRequest } from './run-turn-request';
import type { LoopStep } from './types';
import { writeTranscriptOpening } from './write-transcript-opening';
import { writeTurnInput } from './write-turn-input';

// Refuses images no request can carry, writes the opening the thread needs, compacts when asked,
// stores the inbox and sends the turn's request. A request refused for its size comes back here, and
// the opening rebuilds the transcript before the request goes again.
export async function runLoopTurn(loop: LoopStep): Promise<void> {
  await requireImagesWithinLimit(loop);

  const sent = await readOpeningDefinitions(loop);
  const start = await writeTranscriptOpening(loop, sent);

  await runCompactedRequest(loop, start);
}

async function readOpeningDefinitions(loop: LoopStep): Promise<OpeningDefinitions> {
  const toolSearch = isLoopToolSearch(loop.step.run.profile);

  const listing = await loop.step.run.endpoint.readTools(loop.token, toolSearch);

  const system = renderLoopSystemPrompt(loop.step, listing.groups);

  return { system, tools: listing.tools };
}

// `start` is how the step opened the transcript, or null when it opened none.
async function runCompactedRequest(loop: LoopStep, start: SessionStart | null): Promise<void> {
  const compacted = await runDueCompaction(loop);

  if (compacted.kind === 'stopped') {
    return;
  }

  const requestStart: SessionStart | null =
    compacted.kind === 'summarized' ? { kind: 'compaction' } : start;

  if (isRequestStopped(loop)) {
    return;
  }

  await writeTurnInput(loop, requestStart);

  const end = await runTurnRequest(loop);

  if (end === 'ended') {
    return;
  }

  // The stored overflow asks the opening for a rebuild, and an overflow that no rebuild shrinks
  // waits for you, so the step goes through both again. A step that a kill cut decides the same
  // way, whatever the request limit says.
  if (isRetryDue(loop)) {
    await runLoopTurn(loop);
  }
}

type DueCompaction = { readonly kind: 'none' } | CompactionEnd;

// A compaction that fails leaves the turn on the transcript it has, and the next turn start tries
// again.
function runDueCompaction(loop: LoopStep): Promise<DueCompaction> {
  const need = pickCompaction(loop.records, pickCompactionFacts(loop));

  if (need === null) {
    return Promise.resolve({ kind: 'none' });
  }

  if (need.kind === 'overflow_after_compaction') {
    throw buildOverflowAfterCompaction(loop);
  }

  // A compaction the model API refused is never sent again on the same transcript, so a step that a
  // kill or a step error cut ends as the step that stored the refusal did.
  if (pickCompactionRefusal(loop.records) !== null) {
    return Promise.resolve({ kind: 'failed' });
  }

  if (isRequestStopped(loop)) {
    return Promise.resolve({ kind: 'stopped' });
  }

  return runCompaction(loop, { contextSize: need.contextSize });
}

function buildOverflowAfterCompaction(loop: LoopStep): Error {
  const profile = loop.step.run.model.profile;
  const window = loop.step.run.harness.contextWindow;

  return buildLoopStepError(loop, 'overflow_after_compaction', {
    isWaitingForOwner: true,
    causeText: `The newest message or tool result is larger than the context window of profile ${profile}, which is ${String(window)} tokens. Choose a model with a larger window for the profile, or forget the oversized record.`,
    detail: `the request overflowed the context window of profile ${profile}, which sets context_window to ${String(window)} tokens, right after nixie shortened the transcript. The newest message or tool result is larger than the model's window. Choose a model with a larger window for the profile, or forget the oversized record.`,
  });
}

// true when the turn may send no more requests: it is at the request limit, or an interrupt cut it
function isRequestStopped(loop: LoopStep): boolean {
  const state = { kind: 'needs_request', openRequest: null } as const;

  return pickTurnEnd(state, collectTurnRecords(loop.records), pickTurnFacts(loop)) !== null;
}

function isRetryDue(loop: LoopStep): boolean {
  const state = { kind: 'needs_request', openRequest: null } as const;

  return isRequestDue(state, loop.records, {
    turn: pickTurnFacts(loop),
    compaction: pickCompactionFacts(loop),
  });
}
