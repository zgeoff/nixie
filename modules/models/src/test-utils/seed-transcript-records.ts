import type { LogRecord } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import type { LogSeederDeps } from '@heynixie/log/test-utils';
import invariant from 'tiny-invariant';
import { modelInputAddedCodec } from '../transcript/model-input-added-codec';
import { modelMessageCodec } from '../transcript/model-message-codec';
import { modelRequestEndedCodec } from '../transcript/model-request-ended-codec';
import { modelRequestStartedCodec } from '../transcript/model-request-started-codec';
import { modelTranscriptOpenedCodec } from '../transcript/model-transcript-opened-codec';

const usage = {
  uncachedInputTokens: 120,
  cacheReadTokens: 0,
  cacheWrite5mTokens: 0,
  cacheWrite1hTokens: 0,
  outputTokens: 40,
};

const model = { model: 'claude-test-1', profile: 'chat-direct' };
const definitions = { snapshotHash: 'sha256:test' };

// Writes a transcript on the thread: its opening, a request, the message that answered it, a
// notice, and a second request that failed. Each record but the request starts holds a key.
export async function seedTranscriptRecords(
  deps: Pick<LogSeederDeps, 'log'>,
  thread: string,
): Promise<readonly LogRecord[]> {
  const opening = await writeRecords(deps.log, [
    {
      kind: modelTranscriptOpenedCodec.kind,
      definitions,
      thread,
      payload: modelTranscriptOpenedCodec.encode({
        ...model,
        reason: 'first',
        summary: null,
        cacheKey: '00000000-0000-4000-8000-000000000001',
        systemHash: 'ab'.repeat(32),
        toolsHash: 'cd'.repeat(32),
      }),
      erasable: {
        system: 'You keep the garden log.',
        tools: [],
        messages: [{ role: 'user', content: [{ type: 'text', text: 'The beans are up.' }] }],
      },
    },
    {
      kind: modelRequestStartedCodec.kind,
      definitions,
      thread,
      payload: modelRequestStartedCodec.encode({
        ...model,
        purpose: 'turn',
        stepKey: 'step-garden-1',
        inputHash: 'ef'.repeat(32),
        inputBytes: 812,
      }),
    },
  ]);

  const [, answered] = opening;

  invariant(answered, 'the log wrote the first request');

  const answer = await writeRecords(deps.log, [
    {
      kind: modelMessageCodec.kind,
      definitions,
      thread,
      payload: modelMessageCodec.encode({
        ...model,
        request: answered.sequence,
        stop: 'end',
        calls: 0,
        usage,
      }),
      erasable: {
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: 'I noted the beans.' }],
          source: { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' },
        },
      },
    },
    {
      kind: modelInputAddedCodec.kind,
      definitions,
      thread,
      payload: modelInputAddedCodec.encode({ ...model, source: 'notice' }),
      erasable: {
        messages: [{ role: 'user', content: [{ type: 'text', text: 'Frost tonight.' }] }],
      },
    },
    {
      kind: modelRequestStartedCodec.kind,
      definitions,
      thread,
      payload: modelRequestStartedCodec.encode({
        ...model,
        purpose: 'turn',
        stepKey: 'step-garden-2',
        inputHash: '12'.repeat(32),
        inputBytes: 930,
      }),
    },
  ]);

  const failed = answer.at(-1);

  invariant(failed, 'the log wrote the second request');

  const ending = await writeRecords(deps.log, [
    {
      kind: modelRequestEndedCodec.kind,
      definitions,
      thread,
      payload: modelRequestEndedCodec.encode({
        ...model,
        request: failed.sequence,
        outcome: 'failed',
        error: 'overflow',
        usage,
      }),
      erasable: { detail: 'the input passed the window' },
    },
  ]);

  return [...opening, ...answer, ...ending];
}
