import type { RecordInput } from '@heynixie/log/records';
import {
  buildModelEventRecord,
  modelSessionOpenedCodec,
  modelTranscriptOpenedCodec,
  removeTranscriptKeys,
  serializeInput,
} from '@heynixie/models';
import type { InputMessage, ToolDeclaration } from '@heynixie/wire/loop';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import type { SessionStart } from '../types';
import { hashText } from './hash-text';
import type { OpeningReason } from './pick-opening-reason';
import { readLoopTurnInput } from './read-loop-turn-input';
import type { LoopStep } from './types';
import { writeStepRecords } from './write-step-records';

// The opening record and the rebuild notice that a forget's invalidation asks for share one
// transaction. The keys of the transcript records before the opening go after it. Gives how the
// transcript started, which the turn's input renders from.
export async function writeOpening(
  loop: LoopStep,
  reason: OpeningReason,
  tools: readonly ToolDeclaration[],
): Promise<SessionStart> {
  const run = loop.step.run;
  const source = { definitions: run.context.definitions, model: run.model };
  const start = pickOpeningStart(loop, reason);

  // An opening holds no text of an inbox record the step has, so it renders as of that inbox.
  const rendered = await readLoopTurnInput(loop.step, loop.step.input.inbox, {
    start,
    isOpening: true,
  });

  const opening = rendered.opening;

  invariant(opening !== null, 'an opening read no opening');

  const definitions = run.getDefinitions();

  const notice: RecordInput[] = reason.isNotice
    ? [
        buildModelEventRecord(source, modelSessionOpenedCodec, {
          ...opening.record,
          kind: 'rebuild',
          reason: 'forget',
          personaHash: definitions.personaHash,
          policyHash: definitions.policyHash,
        }),
      ]
    : [];

  const messages: InputMessage[] =
    opening.blocks.length === 0
      ? []
      : [{ role: 'user', content: opening.blocks.map((text) => ({ type: 'text', text })) }];

  const payload = modelTranscriptOpenedCodec.parse({
    ...run.model,
    reason: reason.reason,
    summary: null,
    cacheKey: crypto.randomUUID(),
    systemHash: hashText(rendered.system),
    toolsHash: hashText(serializeInput(tools)),
  });

  const written = await writeStepRecords(loop, [
    {
      kind: modelTranscriptOpenedCodec.kind,
      definitions: source.definitions(),
      payload: modelTranscriptOpenedCodec.encode(payload),
      erasable: { system: rendered.system, tools, messages },
    },
    ...notice,
  ]);

  const [record] = written ?? [];

  invariant(record !== undefined, 'the opening record was not written');

  await removeTranscriptKeys(run.context.log, loop.step.input.taskID, record.sequence);

  return start;
}

function pickOpeningStart(loop: LoopStep, reason: OpeningReason): SessionStart {
  return match(reason.reason)
    .with('first', (): SessionStart =>
      loop.step.marks.sessionKey === null
        ? { kind: 'first' }
        : { kind: 'rebuild', reason: 'lost', lostSessionID: null },
    )
    .with('forget', (): SessionStart => ({
      kind: 'rebuild',
      reason: 'forget',
      lostSessionID: null,
    }))
    .with('age', 'definitions', 'profile', (): SessionStart => ({
      kind: 'rebuild',
      reason: 'lost',
      lostSessionID: null,
    }))
    .exhaustive();
}
