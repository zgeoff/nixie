import { expect, test } from 'bun:test';
import { createTestClient, startE2ENixie } from '@heynixie/server/test-utils';
import { ignoreRejection } from '@zgeoff/std';
import invariant from 'tiny-invariant';

async function setupTest(bytes: number) {
  const nixie = await startE2ENixie({
    loopImages: { count: 1, bytes },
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
  });

  const child = nixie.harness.start();

  const api = await createTestClient(child);

  return { nixie, child, api };
}

test.each([
  { bytes: 1, previews: 0, title: 'without a preview when the preview alone exceeds the limit' },
  { bytes: 1_000_000, previews: 1, title: 'with a preview when it fits' },
])('it saves a drawing and returns its ID $title', async (row) => {
  const ctx = await setupTest(row.bytes);

  ctx.nixie.model.addReplies(
    { toolUse: { name: 'mcp__nixie__image_draw', input: { prompt: 'A copper kettle.' } } },
    { text: 'Saved the kettle.' },
  );

  ignoreRejection(
    ctx.child.request('sendMessage', {
      thread: 'conversation',
      text: 'Draw a copper kettle.',
    }),
    'a failed send never starts the turn that the test waits for',
  );

  const end = await ctx.nixie.waitForRecord(
    (record) =>
      record.thread === 'conversation' &&
      (record.kind === 'model.turn_ended' || record.kind === 'task.step_errored'),
  );

  const gallery = await ctx.api.client.images.list({});

  const [drawn] = gallery.images;

  invariant(drawn);

  const stored = await ctx.api.client.images.readBytes({ image: drawn.image, size: 'full' });

  const body = ctx.nixie.model.requests.at(-1)?.body;

  invariant(body);

  const messages = JSON.stringify(body.messages);

  expect({
    end: end.kind,
    stored: stored.size > 0,
    receivedID: messages.includes(drawn.image),
    previews: messages.match(/"type":"image"/gu)?.length ?? 0,
    roomFields: /isShown|roomLeft/u.test(messages),
  }).toStrictEqual({
    end: 'model.turn_ended',
    stored: true,
    receivedID: true,
    previews: row.previews,
    roomFields: false,
  });
});
