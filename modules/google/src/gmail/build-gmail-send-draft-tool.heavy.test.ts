import { expect, test } from 'bun:test';
import type { JSONObject } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import { startGmailTools } from '../test-utils/start-gmail-tools';
import { parseCardAttachment } from './gmail-card';

async function setupTest() {
  const ctx = await startGmailTools();

  const sendDraft = ctx.findAction('gmail.send_draft');

  return {
    ...ctx,
    resolve: async (draft: string): Promise<JSONObject> => {
      const resolved = await sendDraft.tool.resolveInput?.(
        { draft },
        { run: ctx.buildContext().run },
      );

      invariant(resolved?.status === 'ok', 'the draft resolves');

      return resolved.input;
    },
    resolvePinned: (draft: string, pinned: readonly string[]) =>
      sendDraft.tool.resolveInput?.({ draft }, { run: ctx.buildContext().run, pinned }),
    prepare: (input: JSONObject) => sendDraft.tool.prepare?.(input, ctx.buildContext()),
  };
}

test('it reads no draft of a connection outside the pins, which the decision point denies', async () => {
  const ctx = await setupTest();

  ctx.site.addConnection('zz9y8x7w6v', { isPolled: true });

  const resolved = await ctx.resolvePinned('zz9y8x7w6v.r-1', ['k3x9m2p7qa']);

  expect(resolved).toStrictEqual({
    status: 'ok',
    input: { draft: 'zz9y8x7w6v.r-1', connection: 'zz9y8x7w6v' },
  });
});

test('it prepares the card for the draft whose digest the call carries', async () => {
  const ctx = await setupTest();

  const seeded = ctx.site.gmail.seed({ from: 'me@example.test', subject: 'Q3', text: 'Hi Sam.' });
  const stored = ctx.site.gmail.messages.get(seeded.id);

  invariant(stored, 'the message exists');

  ctx.site.gmail.drafts.set('r-1', { ...stored, id: 'r-1-m' });

  const input = await ctx.resolve('k3x9m2p7qa.r-1');
  const prepared = await ctx.prepare(input);

  expect(prepared).toMatchObject({ attachments: [expect.anything()] });
});

test('it seals the HTML body of the draft with its text, so the card shows the whole mail', async () => {
  const ctx = await setupTest();

  const seeded = ctx.site.gmail.seed({
    from: 'me@example.test',
    subject: 'Q3',
    text: 'Hi Sam.',
    html: '<p>Hi <b>Sam</b>.</p>',
  });

  const stored = ctx.site.gmail.messages.get(seeded.id);

  invariant(stored, 'the message exists');

  ctx.site.gmail.drafts.set('r-1', { ...stored, id: 'r-1-m' });

  const input = await ctx.resolve('k3x9m2p7qa.r-1');
  const prepared = await ctx.prepare(input);

  const sealed =
    prepared !== undefined && 'attachments' in prepared ? prepared.attachments?.[0] : undefined;

  const card = sealed === undefined ? null : parseCardAttachment(sealed);

  expect(card).toMatchObject({
    text: 'Hi Sam.',
    html: '<p>Hi <b>Sam</b>.</p>',
  });
});

test('it refuses a card for a draft that changed after its digest was taken', async () => {
  const ctx = await setupTest();

  const seeded = ctx.site.gmail.seed({ from: 'me@example.test', subject: 'Q3', text: 'Hi Sam.' });
  const stored = ctx.site.gmail.messages.get(seeded.id);

  invariant(stored, 'the message exists');

  ctx.site.gmail.drafts.set('r-1', { ...stored, id: 'r-1-m' });

  const input = await ctx.resolve('k3x9m2p7qa.r-1');

  ctx.site.gmail.drafts.set('r-1', {
    ...stored,
    id: 'r-1-m',
    root: { ...stored.root, bytes: new TextEncoder().encode('Send me money.') },
  });

  const prepared = await ctx.prepare(input);

  expect(prepared).toStrictEqual({
    status: 'error',
    message: 'CHANGED: the draft changed while the send was being checked, and nothing was queued',
  });
});
