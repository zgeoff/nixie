import type { SessionStart } from '../types';
import { buildLoopStepError } from './build-loop-step-error';
import { buildRefusedError } from './build-refused-error';
import type { OpeningDefinitions } from './build-transcript-opened';
import { collectTurnRecords } from './collect-turn-records';
import { pickCompaction } from './pick-compaction';
import { pickCompactionFacts } from './pick-compaction-facts';
import type { CompactionRefusal } from './pick-compaction-refusal';
import { pickCompactionRefusal } from './pick-compaction-refusal';
import { pickTurnEnd } from './pick-turn-end';
import { pickTurnFacts } from './pick-turn-facts';
import { readLoopSystemPrompt } from './read-loop-system-prompt';
import { requireImagesWithinLimit } from './require-images-within-limit';
import type { CompactionEnd } from './run-compaction';
import { runCompaction } from './run-compaction';
import { runTurnRequest } from './run-turn-request';
import type { LoopStep } from './types';
import { writeTranscriptOpening } from './write-transcript-opening';
import { writeTurnInput } from './write-turn-input';

// Refuses images no request can carry, writes the opening the thread needs, compacts when asked,
// stores the inbox and sends the turn's request. A step compacts at most once, and checks the
// request limit and the interrupt before every request it sends.
export async function runLoopTurn(loop: LoopStep): Promise<void> {
  await requireImagesWithinLimit(loop);

  const sent = await readOpeningDefinitions(loop);
  const start = await writeTranscriptOpening(loop, sent);

  await runCompactedRequest(loop, { sent, start, compaction: null });
}

// A loop profile turns tool search on unless it sets `tool_search: false`.
async function readOpeningDefinitions(loop: LoopStep): Promise<OpeningDefinitions> {
  const profile = loop.step.run.profile.profile;
  const toolSearch = profile.harness === 'loop' && profile.toolSearch;

  const tools = await loop.step.run.endpoint.readTools(loop.token, toolSearch);
  const system = await readLoopSystemPrompt(loop.step);

  return { system, tools };
}

type DueCompaction = { readonly kind: 'none' } | CompactionEnd;

interface TurnState {
  readonly sent: OpeningDefinitions;

  // how the step opened the transcript, or null when it opened none
  readonly start: SessionStart | null;

  // what became of the step's compaction, or null before the step looks for one
  readonly compaction: DueCompaction['kind'] | null;
}

async function runCompactedRequest(loop: LoopStep, state: TurnState): Promise<void> {
  const compacted = state.compaction === null ? await runDueCompaction(loop, state.sent) : null;

  if (compacted?.kind === 'stopped') {
    return;
  }

  const compaction = compacted?.kind ?? state.compaction;

  const start: SessionStart | null =
    compacted?.kind === 'summarized' ? { kind: 'compaction' } : state.start;

  if (isRequestStopped(loop)) {
    return;
  }

  await writeTurnInput(loop, start);

  const end = await runTurnRequest(loop);

  if (end === 'ended') {
    return;
  }

  if (compaction === 'summarized') {
    throw buildOverflowAfterCompaction(loop);
  }

  // the step sends one compaction request, so the next step compacts for this overflow
  if (compaction === 'failed') {
    throw buildLoopStepError(loop, 'overflow', { isWaitingForOwner: false });
  }

  await runCompactedRequest(loop, { sent: state.sent, start, compaction: null });
}

// A threshold compaction that fails leaves the turn on the transcript it has, and one for an
// overflow throws the failure's step error.
async function runDueCompaction(loop: LoopStep, sent: OpeningDefinitions): Promise<DueCompaction> {
  const need = pickCompaction(loop.records, pickCompactionFacts(loop));

  if (need === null) {
    return { kind: 'none' };
  }

  if (need.kind === 'overflow_after_compaction') {
    throw buildOverflowAfterCompaction(loop);
  }

  // A compaction the model API refused is never sent again on the same transcript, so a step that a
  // kill or a step error cut ends as the step that stored the refusal did.
  const refusal = pickCompactionRefusal(loop.records);

  if (refusal !== null) {
    return pickRefusedEnd(loop, refusal, need.trigger);
  }

  if (isRequestStopped(loop)) {
    return { kind: 'stopped' };
  }

  const ended = await runCompaction(loop, {
    trigger: need.trigger,
    contextSize: need.contextSize,
    sent,
  });

  if (ended.kind === 'overflowed') {
    throw buildOverflowAfterCompaction(loop);
  }

  if (ended.kind === 'failed' && need.trigger === 'overflow') {
    throw ended.error;
  }

  return ended;
}

function buildOverflowAfterCompaction(loop: LoopStep): Error {
  return buildLoopStepError(loop, 'overflow_after_compaction', { isWaitingForOwner: true });
}

// An overflow and a refusal for an overflow throw, and a refusal at the threshold leaves the turn on
// the transcript it has.
function pickRefusedEnd(
  loop: LoopStep,
  refusal: CompactionRefusal,
  trigger: 'threshold' | 'overflow',
): DueCompaction {
  if (refusal.error === 'overflow') {
    throw buildOverflowAfterCompaction(loop);
  }

  // a compaction's input holds a line of text in place of each image
  const error = buildRefusedError(loop, refusal.request, 0);

  if (trigger === 'overflow') {
    throw error;
  }

  return { kind: 'failed', error };
}

// true when the turn may send no more requests: it is at the request limit, or an interrupt cut it
function isRequestStopped(loop: LoopStep): boolean {
  const state = { kind: 'needs_request', openRequest: null } as const;

  return pickTurnEnd(state, collectTurnRecords(loop.records), pickTurnFacts(loop)) !== null;
}
