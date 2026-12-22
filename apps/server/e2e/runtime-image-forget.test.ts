import { expect, test } from 'bun:test';
import { createTestClient, sendClientMessage, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import invariant from 'tiny-invariant';

async function setupTest() {
  const nixie = await startE2ENixie({
    isVoiceOff: true,
    extraConfig: [
      'images:',
      '  default: easel',
      '  profiles:',
      '    easel:',
      '      provider: openai',
      '      model: image-test-1',
      '      credential: deployment:easel',
      '      prices: { 1024x1024: 40000, 1536x1024: 60000, 1024x1536: 60000 }',
    ],
    extraSecrets: ['connector_credentials:', '  easel: local-fixture-only'],
    extraRulesText: ['allow-forget:', '  outcome: allow', '  tools: [image.forget]', ''].join('\n'),
  });

  const child = nixie.harness.start();

  const api = await createTestClient(child);

  return { nixie, child, api };
}

test('it finishes a queued image forget on the first attempt after the calling turn stops waiting', async () => {
  const ctx = await setupTest();

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__image_draw', input: { prompt: 'A pink paper crane.' } } },
    { text: 'Saved the crane.' },
  );

  await sendClientMessage(ctx.api.client, { text: 'Draw a paper crane.' }, 'Saved the crane.');

  const gallery = await ctx.api.client.images.list({});

  const [drawn] = gallery.images;

  invariant(drawn);

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__image_forget', input: { image: drawn.image } } },
    { text: 'Queued the removal.' },
    { text: 'Removed the drawing.' },
  );

  ignoreRejection(
    ctx.child.request('sendMessage', { thread: 'conversation', text: 'Forget that drawing.' }),
    'a failed send never starts the turn that the test waits for',
  );

  const started = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'erasure.started' && record.payload['kind'] === 'image',
  );

  await ctx.nixie.harness.advance(10_001);

  const finished = await ctx.nixie.waitForRecord(
    (record) => record.kind === 'erasure.finished' && record.payload['kind'] === 'image',
  );

  const outcome = await ctx.nixie.waitForRecord(
    (record) =>
      record.kind === 'action.outcome' &&
      record.thread === 'conversation' &&
      record.sequence > started.sequence,
  );

  const read = await ctx.api.client.images.read({ image: drawn.image });
  const records = await ctx.nixie.readRecords();

  expect({
    image: finished.payload['shortID'],
    forgotten: read.isForgotten,
    status: outcome.payload['status'],
    attempt: outcome.payload['attempt'],
    interruptions: records.filter(
      (record) =>
        record.thread === 'conversation' &&
        record.kind === 'task.step_interrupted' &&
        record.payload['isHeld'] !== true,
    ),
  }).toStrictEqual({
    image: drawn.image,
    forgotten: true,
    status: 'done',
    attempt: 1,
    interruptions: [],
  });
});
