import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import { SendRefusedError } from '@heynixie/kernel';
import { waitForQuiet } from '@heynixie/kernel/test-utils';
import { waitFor } from '@zgeoff/testing';
import { rulePhotosAsk } from '../test-utils/rule-photos-ask.ts';
import { startImagesHost } from '../test-utils/start-images-host.ts';

function setupTest() {
  return startImagesHost();
}

test('it draws a picture, keeps it as a PNG in its own size, and shows it', async () => {
  const ctx = await setupTest();

  ctx.main.replyWith(async () => ({
    kind: 'image',
    bytes: await encodeTestPicture({ width: 60, height: 40 }, 'jpeg'),
  }));

  const drawn = await ctx.assistant('images.draw', { prompt: 'a small cove at dusk' });

  expect(drawn).toMatchObject({
    kind: 'done',
    value: {
      imageID: expect.any(String),
      fromImageID: null,
      profile: 'main',
      model: 'model-a',
      size: '60x40',
      fileID: expect.any(String),
    },
  });
});

test('it sends the prompt, the model of the profile, the size and the key, and charges the price of the size', async () => {
  const ctx = await setupTest();

  await ctx.draw({ prompt: 'a cove', size: '1024x1536' });

  expect({
    requests: ctx.main.requests,
    keys: ctx.keysSent,
    charges: ctx.spending.listCharges(),
  }).toStrictEqual({
    requests: [
      { model: 'model-a', prompt: 'a cove', size: '1024x1536', source: null, references: [] },
    ],
    keys: ['Bearer main-key-1234'],
    charges: [0.06],
  });
});

test('it edits a kept picture by sending it padded to the size nearest its shape, and links the edit to it', async () => {
  const ctx = await setupTest();
  const first = await ctx.draw({ prompt: 'a cove' });

  const edit = await ctx.assistant('images.draw', {
    prompt: 'move the boat right',
    fromImageID: first.imageID,
  });

  const [, sent] = ctx.main.requests;

  const padded = await new Bun.Image(sent?.source ?? new Uint8Array(0)).metadata();

  expect(edit).toMatchObject({ kind: 'done', value: { fromImageID: first.imageID } });

  expect([sent?.size, padded.width, padded.height, sent?.references]).toStrictEqual([
    '1536x1024',
    1536,
    1024,
    [],
  ]);
});

test('it sends the reference beside the prompt and leaves its ID out of the drawing record', async () => {
  const ctx = await setupTest();
  const keeper = await ctx.draw({ prompt: 'a keeper' });

  const drawn = await ctx.draw({
    prompt: 'the keeper rowing',
    referenceImageIDs: [keeper.imageID],
  });

  const log = await ctx.host.readOpenedLog();

  const event = log.findLast((entry) => entry.envelope.kind === 'images.drawn');

  expect(event?.envelope.clear).toStrictEqual({
    file: drawn.fileID,
    from: null,
    profile: 'main',
    model: 'model-a',
    size: '100x50',
  });

  const sizes = await Promise.all(
    (ctx.main.requests[1]?.references ?? []).map((bytes) => new Bun.Image(bytes).metadata()),
  );

  expect([sizes, ctx.main.requests[1]?.source]).toMatchObject([
    [{ width: 100, height: 50, format: 'png' }],
    null,
  ]);
});

test('it passes on a refusal in the words of the provider with the profiles, and gives the money back', async () => {
  const ctx = await setupTest();

  ctx.main.replyWith(() => ({
    kind: 'refused',
    message: 'The request was rejected.',
    isBilled: false,
  }));

  const refused = await ctx.assistant('images.draw', { prompt: 'a keeper asleep' });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'provider-refused',
      said: 'The request was rejected.',
      profiles: [
        { profile: 'main', model: 'model-a', isConnected: true, isDefault: true },
        { profile: 'second', model: 'model-b', isConnected: true, isDefault: false },
      ],
    },
  });

  expect(JSON.stringify(refused)).not.toContain('dollars');
  expect([ctx.main.requests.length, ctx.spending.listCharges()]).toStrictEqual([1, []]);
});

test('it draws a refused prompt with another profile', async () => {
  const ctx = await setupTest();

  ctx.main.replyWith(() => ({ kind: 'refused', message: 'no', isBilled: false }));

  await ctx.assistant('images.draw', { prompt: 'a keeper asleep' });
  await ctx.draw({ prompt: 'a keeper asleep', profile: 'second' });

  expect(ctx.second.requests.map((request) => request.model)).toStrictEqual(['model-b']);
});

test.each(['refused', 'failed'] as const)(
  'it keeps the charge when the provider billed a draw that it %s, and never tries again',
  async (kind) => {
    const ctx = await setupTest();

    ctx.main.replyWith(() => ({ kind, message: 'no picture', isBilled: true }));

    await ctx.assistant('images.draw', { prompt: 'a keeper asleep' });

    expect([ctx.main.requests.length, ctx.spending.listCharges()]).toStrictEqual([1, [0.04]]);
  },
);

test('it tries 3 times in all after failures that cost nothing, waiting 1 second and then 2, and gives the money back', async () => {
  const ctx = await setupTest();

  const atMs: number[] = [];

  ctx.main.replyWith(() => {
    atMs.push(ctx.host.clock.now());

    return { kind: 'failed', message: 'overloaded', isBilled: false };
  });

  const drawing = ctx.assistant('images.draw', { prompt: 'a cove' });

  await waitFor(() => {
    expect(atMs).toHaveLength(1);
  });

  await waitForQuiet();

  ctx.host.clock.advance(1000);

  await waitForQuiet();

  ctx.host.clock.advance(2000);

  const failed = await drawing;

  expect(failed).toMatchObject({ kind: 'sent', outcome: { kind: 'failed', reason: 'overloaded' } });
  expect(failed).not.toHaveProperty('outcome.mayHaveGone');
  expect([atMs, ctx.spending.listCharges()]).toStrictEqual([[0, 1000, 3000], []]);
});

test('it waits as long as the provider asks after a rate limit, and then keeps the picture', async () => {
  const ctx = await setupTest();

  const atMs: number[] = [];

  ctx.main.replyWith(async () => {
    atMs.push(ctx.host.clock.now());

    return atMs.length === 1
      ? { kind: 'rate-limited', retryAfterMs: 5000, message: 'slow down' }
      : { kind: 'image', bytes: await encodeTestPicture({ width: 60, height: 40 }, 'png') };
  });

  const drawing = ctx.assistant('images.draw', { prompt: 'a cove' });

  await waitFor(() => {
    expect(atMs).toHaveLength(1);
  });

  await waitForQuiet();

  ctx.host.clock.advance(5000);

  const drawn = await drawing;

  expect([drawn.kind, atMs, ctx.spending.listCharges()]).toStrictEqual(['done', [0, 5000], [0.04]]);
});

test('it starts no wait that would end more than 15 seconds after the call began', async () => {
  const ctx = await setupTest();

  ctx.main.replyWith(() => ({ kind: 'rate-limited', retryAfterMs: 15_001, message: 'slow down' }));

  const failed = await ctx.assistant('images.draw', { prompt: 'a cove' });

  expect(failed).toMatchObject({ kind: 'sent', outcome: { kind: 'failed', reason: 'slow down' } });
  expect([ctx.main.requests.length, ctx.spending.listCharges()]).toStrictEqual([1, []]);
});

test('it tries again when no connection opened', async () => {
  const ctx = await setupTest();

  const calls = { count: 0 };

  ctx.network.at = () => {
    calls.count += 1;

    return calls.count === 1
      ? Promise.reject(
          new SendRefusedError('nobody answers', { changed: 'nothing', canClear: true }),
        )
      : Promise.resolve();
  };

  const drawing = ctx.draw({ prompt: 'a cove' });

  await waitFor(() => {
    expect(calls.count).toBe(1);
  });

  await waitForQuiet();

  ctx.host.clock.advance(1000);

  await drawing;

  expect([ctx.main.requests.length, ctx.spending.listCharges()]).toStrictEqual([1, [0.04]]);
});

test('it gives the money back when a rate limit is followed by a disconnect', async () => {
  const ctx = await setupTest();

  ctx.main.replyWith(() => ({ kind: 'rate-limited', retryAfterMs: 5000, message: 'slow down' }));

  const drawing = ctx.assistant('images.draw', { prompt: 'a cove' });

  await waitFor(() => {
    expect(ctx.main.requests).toHaveLength(1);
  });

  await waitForQuiet();

  await ctx.disconnect('main');

  ctx.host.clock.advance(5000);

  const failed = await drawing;

  expect(failed).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
  expect(failed).not.toHaveProperty('outcome.mayHaveGone');
  expect([ctx.main.requests.length, ctx.spending.listCharges()]).toStrictEqual([1, []]);
});

test('it keeps the charge and never tries again when the connection breaks after the request left', async () => {
  const ctx = await setupTest();

  const calls = { count: 0 };

  ctx.network.at = () => {
    calls.count += 1;

    return Promise.reject(new Error('the connection broke'));
  };

  const failed = await ctx.assistant('images.draw', { prompt: 'a cove' });

  expect(failed).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', mayHaveGone: true },
  });

  expect([calls.count, ctx.spending.listCharges()]).toStrictEqual([1, [0.04]]);
});

test('it ends a draw whose provider stays silent for 2 minutes, and keeps the charge', async () => {
  const ctx = await setupTest();

  const calls = { count: 0 };

  ctx.main.replyWith(
    (_request, signal) =>
      new Promise((_resolve, reject) => {
        calls.count += 1;

        signal.addEventListener('abort', () => {
          reject(new Error('aborted'));
        });
      }),
  );

  const drawing = ctx.assistant('images.draw', { prompt: 'a cove' });

  await waitFor(() => {
    expect(calls.count).toBe(1);
  });

  await waitForQuiet();

  ctx.host.clock.advance(120_000);

  await waitForQuiet();

  // the 5 seconds that an attempt gets to wind up
  ctx.host.clock.advance(5000);

  const failed = await drawing;

  expect(failed).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', mayHaveGone: true },
  });

  expect([calls.count, ctx.spending.listCharges()]).toStrictEqual([1, [0.04]]);
});

test('it fails a draw that a kill cut short, keeps the charge, and never draws it again', async () => {
  const ctx = await setupTest();

  const calls = { count: 0 };

  ctx.main.replyWith(() => {
    calls.count += 1;

    return new Promise(() => {});
  });

  void ctx.assistant('images.draw', { prompt: 'a cove' });

  await waitFor(() => {
    expect(calls.count).toBe(1);
  });

  await ctx.crash();

  await waitForQuiet();

  const listed = await ctx.assistant('images.list', {});

  expect(listed).toMatchObject({ kind: 'done', value: { images: [] } });
  expect([calls.count, ctx.spending.listCharges()]).toStrictEqual([1, [0.04]]);
});

test('it keeps the charge of a reply that is no picture', async () => {
  const ctx = await setupTest();

  ctx.main.replyWith(() => ({ kind: 'image', bytes: new Uint8Array([1, 2, 3]) }));

  const failed = await ctx.assistant('images.draw', { prompt: 'a cove' });

  expect(failed).toMatchObject({
    kind: 'refused',
    refusal: {
      kind: 'failed',
      said: "The provider sent a picture that nixie can't keep: it does not decode as a picture.",
      profiles: [
        { profile: 'main', model: 'model-a', isConnected: true, isDefault: true },
        { profile: 'second', model: 'model-b', isConnected: true, isDefault: false },
      ],
    },
  });

  expect(ctx.spending.listCharges()).toStrictEqual([0.04]);
});

test.each([
  { problem: 'an unknown picture', input: { fromImageID: 'img_none' }, kind: 'no-image' },
  { problem: 'an unknown reference', input: { referenceImageIDs: ['img_none'] }, kind: 'no-image' },
  { problem: 'an unknown profile', input: { profile: 'easel' }, kind: 'no-profile' },
])('it refuses $problem before any charge, and no request leaves', async (row) => {
  const ctx = await setupTest();
  const refused = await ctx.assistant('images.draw', { prompt: 'a cove', ...row.input });

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: row.kind } });
  expect([ctx.keysSent, ctx.spending.listCharges()]).toStrictEqual([[], []]);
});

test('it names every profile with its model when it refuses an unknown one', async () => {
  const ctx = await startImagesHost({ connect: ['main'] });
  const refused = await ctx.assistant('images.draw', { prompt: 'a cove', profile: 'easel' });

  expect(refused).toMatchObject({
    kind: 'refused',
    sentence:
      'There is no image profile easel. The profiles are main (model-a, the default); second (model-b, unavailable).',
  });
});

test('it names every profile with its model when the provider of one is not connected', async () => {
  const ctx = await startImagesHost({ connect: ['main'] });
  const refused = await ctx.assistant('images.draw', { prompt: 'a cove', profile: 'second' });

  expect(refused).toMatchObject({
    kind: 'refused',
    sentence:
      'The profile second can’t draw yet. Choose an account and allow pictures for it. The profiles are main (model-a, the default); second (model-b, unavailable).',
  });
});

test('it refuses a forgotten picture by its ID, before any charge', async () => {
  const ctx = await setupTest();
  const first = await ctx.draw({ prompt: 'a cove' });

  await ctx.assistant('images.forget', { imageID: first.imageID });

  const refused = await ctx.assistant('images.draw', {
    prompt: 'warmer',
    fromImageID: first.imageID,
  });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'forgotten', imageID: first.imageID },
  });

  expect(ctx.main.requests).toHaveLength(1);
});

test.each(['source', 'references'] as const)(
  'it refuses a profile that takes no %s, and lists the profiles',
  async (part) => {
    const ctx = await setupTest();
    const first = await ctx.draw({ prompt: 'a cove' });

    ctx.second.takes[part] = false;

    const refused = await ctx.assistant('images.draw', {
      prompt: 'warmer',
      profile: 'second',
      ...(part === 'source'
        ? { fromImageID: first.imageID }
        : { referenceImageIDs: [first.imageID] }),
    });

    expect(refused).toMatchObject({
      kind: 'refused',
      refusal: {
        kind: 'takes-no-picture',
        profile: 'second',
        profiles: [
          { profile: 'main', model: 'model-a', isConnected: true, isDefault: true },
          { profile: 'second', model: 'model-b', isConnected: true, isDefault: false },
        ],
      },
      sentence:
        'The profile second draws from words alone. The profiles are main (model-a, the default); second (model-b).',
    });

    expect(ctx.second.requests).toStrictEqual([]);
  },
);

test('it refuses a size beside a picture to change', async () => {
  const ctx = await setupTest();
  const first = await ctx.draw({ prompt: 'a cove' });

  const invalid = await ctx.assistant('images.draw', {
    prompt: 'warmer',
    fromImageID: first.imageID,
    size: '1024x1024',
  });

  expect(invalid).toMatchObject({ kind: 'invalid', issues: [{ path: ['size'] }] });
});

test('it draws at a price that nobody has set, and tells the rules and the charge that it is unknown', async () => {
  const prices: unknown[] = [];

  const ctx = await startImagesHost({
    policy: (_wired, input) => {
      if (input.operation === 'images.draw') {
        prices.push(input.impact.price);
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'all goes', credits: [] } });
    },
  });

  await ctx.you('images.change-settings', {
    profiles: { main: { connectionID: 'main', provider: 'main', model: 'unlisted' } },
  });

  const drawn = await ctx.assistant('images.draw', { prompt: 'a cove' });

  expect([drawn.kind, prices[0], ctx.spending.listCharges()]).toStrictEqual(['done', null, [null]]);
});

test('it shows the price to the rules and in the profile list, and leaves it out of the picture', async () => {
  const prices: unknown[] = [];

  const ctx = await startImagesHost({
    policy: (_wired, input) => {
      if (input.operation === 'images.draw') {
        prices.push([input.impact.price, input.impact.destinations]);
      }

      return Promise.resolve({ kind: 'allow', reason: { text: 'all goes', credits: [] } });
    },
  });

  const drawn = await ctx.assistant('images.draw', { prompt: 'a cove' });
  const profiles = await ctx.assistant('images.profiles', {});

  expect(prices[0]).toStrictEqual([0.04, [{ kind: 'host', id: 'main.example' }]]);
  expect(JSON.stringify(drawn)).not.toContain('0.04');

  expect(profiles).toMatchObject({
    kind: 'done',
    value: [
      {
        profile: 'main',
        provider: 'main',
        generate: true,
        edit: true,
        maxReferences: 4,
        dollars: { '1024x1024': 0.04 },
      },
      { profile: 'second', provider: 'second' },
    ],
  });
});

test('it asks before a photo of yours goes to a provider, as the source or a reference', async () => {
  const ctx = await startImagesHost({ policy: rulePhotosAsk });
  const photo = await ctx.writePicture('photo');
  const imported = await ctx.import(photo.fileID);

  const asSource = await ctx.assistant('images.draw', {
    prompt: 'a cartoon of this',
    fromImageID: imported.imageID,
  });

  const asReference = await ctx.assistant('images.draw', {
    prompt: 'the same fence at night',
    referenceImageIDs: [imported.imageID],
  });

  expect([asSource.kind, asReference.kind, ctx.keysSent]).toStrictEqual(['asked', 'asked', []]);
});

test('it asks nothing before an edit of a picture that was drawn from a photo of yours', async () => {
  const photos = { asks: false };

  const ctx = await startImagesHost({
    policy: (wired, input) =>
      photos.asks
        ? rulePhotosAsk(wired, input)
        : Promise.resolve({ kind: 'allow', reason: { text: 'all goes', credits: [] } }),
  });

  const photo = await ctx.writePicture('photo');
  const imported = await ctx.import(photo.fileID);
  const cartoon = await ctx.draw({ prompt: 'a cartoon', fromImageID: imported.imageID });

  photos.asks = true;

  const again = await ctx.assistant('images.draw', {
    prompt: 'warmer',
    fromImageID: cartoon.imageID,
  });

  expect(again.kind).toBe('done');
});

test('it asks nothing before an edit of a drawing or of a picture that a code run wrote', async () => {
  const ctx = await startImagesHost({ policy: rulePhotosAsk });
  const chart = await ctx.writePicture('code');
  const imported = await ctx.import(chart.fileID);
  const drawing = await ctx.draw({ prompt: 'a cove' });

  await ctx.draw({
    prompt: 'the chart on a wall in the cove',
    fromImageID: drawing.imageID,
    referenceImageIDs: [imported.imageID],
  });

  expect(ctx.main.requests).toHaveLength(2);
});

test('it is offered only while a provider is connected, and the library stays', async () => {
  const ctx = await startImagesHost({ connect: ['main'] });

  await ctx.draw({ prompt: 'a cove' });
  await ctx.disconnect('main');

  const refused = await ctx.assistant('images.draw', { prompt: 'one more cove' });
  const listed = await ctx.assistant('images.list', {});

  expect(refused).toMatchObject({ kind: 'refused', refusal: { kind: 'not-connected' } });
  expect(listed).toMatchObject({ kind: 'done', value: { images: [{ prompt: 'a cove' }] } });
});

test('it uses the reported cost even when the picture cannot be kept', async () => {
  const ctx = await setupTest();

  ctx.main.replyWith(() => ({ kind: 'image', bytes: new Uint8Array([2]), reportedDollars: 0.013 }));

  await ctx.assistant('images.draw', { prompt: 'cove' });

  expect(ctx.spending.listCharges()).toStrictEqual([0.013]);
});

test('it only charges for references beyond the ones included in the base price', async () => {
  const entry = {
    model: 'model-a',
    name: 'Ink',
    description: 'Ink',
    generate: true,
    edit: true,
    maxReferences: 3,
    extraReference: 0.01,
    includedReferences: 1,
    dollars: { '1024x1024': 0.05, '1536x1024': 0.05, '1024x1536': 0.05 },
  };

  const ctx = await startImagesHost({ models: [entry] });

  await ctx.you('images.change-settings', {
    defaultProfile: 'lantern',
    profiles: { lantern: { connectionID: 'main', provider: 'main', model: 'model-a' } },
  });

  const image = await ctx.draw({ prompt: 'A lantern' });

  await ctx.draw({
    prompt: 'Two lanterns',
    fromImageID: image.imageID,
    referenceImageIDs: [image.imageID],
  });

  expect(ctx.spending.listCharges()).toStrictEqual([0.05, 0.05]);
});
