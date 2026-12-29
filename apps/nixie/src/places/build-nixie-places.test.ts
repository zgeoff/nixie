import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONVERSATION_THREAD_ID } from '@heynixie/conversation';
import { defineFeature } from '@heynixie/kernel';
import type { InputOf } from '@heynixie/kernel/test-utils';
import type { RuleBody } from '@heynixie/rules';
import { throwHookFailure } from '@heynixie/store-sqlite/test-utils';
import { systemClock } from '@zgeoff/std';
import { waitFor } from '@zgeoff/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { NixieOperations } from '../start/build-nixie-features.ts';
import { systemIDs } from '../start/system-ids.ts';
import { startTestNixie } from '../start/test-utils/start-test-nixie.ts';
import { writeInstalledStore } from '../test-utils/write-installed-store.ts';

// The standard distribution, and a stand-in for the mail, texts and pages that no feature reaches yet.
async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-places-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  const installed = await writeInstalledStore(folder);

  const sent: string[] = [];
  const letter = z.object({ kind: z.string(), to: z.array(z.string()) });
  const kit = defineFeature<object>()({ name: 'post', subjects: {}, migrations: [] });

  const feature = kit.feature({
    operations: {
      'post.send': kit.operation({
        description: 'Sends a letter to places outside nixie.',
        input: letter,
        output: z.null(),
        impact: (input) => ({
          changesData: true,
          undoable: false,
          destinations: input.to.map((id) => ({ kind: input.kind, id })),
          widensAccess: false,
          uses: [],
          price: 0,
        }),
        describe: (input) => ({ sentence: `Send a letter to ${input.to.join(', ')}`, fields: [] }),
        apply: (tx, input) => tx.send(input),
        send: {
          intent: letter,
          retry: { kind: 'repeatable' },
          attempt: (intent) => {
            sent.push(...intent.to);

            return Promise.resolve(null);
          },
          record: () => Promise.resolve(),
        },
      }),
    },
  });

  // Only what a feature brings can be reached beside the operations of the distribution itself.
  const carrier = defineFeature<object>()({
    name: 'carrier',
    subjects: {},
    migrations: [],
  }).feature({
    operations: {},
    features: () => [feature],
    usableBy: ['conversation'],
  });

  const started = await startTestNixie({
    config: { ...installed, homeZone: 'UTC' },
    deps: { clock: systemClock, ids: systemIDs, log: throwHookFailure },
    add: () => ({ features: [carrier], rows: {} }),
  });

  invariant(started.kind === 'started', `nixie did not start: ${JSON.stringify(started)}`);

  const nixie = started.nixie;

  onTestFinished(async () => {
    await nixie.stop({ graceMs: 0 });
  });

  const assistant = nixie.host.capability(
    nixie.actors.assistant,
    ['what carrier brings', 'places.block', 'places.remove', 'places.mark', 'rules.change'],
    { cause: [{ type: 'threads.thread', id: CONVERSATION_THREAD_ID }] },
  );

  const writeRule = async (body: RuleBody) => {
    const written = await nixie.you.act('rules.change', { kind: 'write', body });

    invariant(written.kind === 'done', `the rule write ended ${written.kind}`);
  };

  return {
    nixie,
    sent,
    assistant,
    mark: (place: string) => nixie.you.act('places.mark', { places: [{ place }] }),
    block: (place: string) => nixie.you.act('places.block', { place }),
    writeRule,
    allowKnown: () =>
      writeRule({
        name: 'post to known places',
        ruling: 'allow',
        effects: ['post.send'],
        impact: { destinations: [{ kind: 'address', in: ['@known'] }] },
      }),
    approve: (
      questionID: InputOf<NixieOperations['kernel.answer']>['questionID'],
      seenDescriptionVersion: string,
    ) =>
      nixie.you.act('kernel.answer', {
        questionID,
        choice: 'approve',
        seenDescriptionVersion,
      }),
    send: async (kind: string, ...to: readonly string[]) => {
      const result = await assistant.actByName('post.send', { kind, to: [...to] });

      return result.kind;
    },
    readCard: async () => {
      const questions = await nixie.you.act('kernel.questions', { state: 'open' });

      invariant(questions.kind === 'done', 'the questions read');

      const [card] = questions.value;

      invariant(card?.description.kind === 'drawn', 'a drawn card waits');

      return {
        questionID: card.id,
        version: card.description.version,
        fields: card.description.value.fields.map((field) => field.label),
        detail: card.reason.kind === 'ruling' ? card.reason.reason.detail : null,
      };
    },
  };
}

test.each<[string, string, string, string]>([
  ['the address itself', 'robin@bücher.example', 'address', 'robin@bücher.example'],
  ['the address in capitals', 'robin@bücher.example', 'address', 'ROBIN@BÜCHER.EXAMPLE'],
  ['a dot at its end', 'robin@bücher.example', 'address', 'robin@bücher.example.'],
  [
    'the address with its domain in the xn-- form',
    'robin@xn--bcher-kva.example',
    'address',
    'robin@xn--bcher-kva.example',
  ],
  ['a capital in split letters', 'J\u{30C}im@shop.example', 'address', 'J\u{30C}im@shop.example'],
  [
    'an address at a blocked mail domain in the xn-- form',
    '@xn--bcher-kva.example',
    'address',
    'robin@xn--bcher-kva.example',
  ],
  ['an address at a blocked mail domain', '@shop.example', 'address', 'Robin@Shop.example.'],
  ['a number with spaces', '+447700900123', 'phone-number', '+44 7700 900123'],
  ['a subdomain of a blocked site', 'ads.example', 'host', 'cdn.ads.example'],
])(
  'it refuses to reach a blocked place written as %s, whatever a rule allows',
  async (_title, blocked, kind, to) => {
    const ctx = await setupTest();

    await ctx.writeRule({ name: 'post freely', ruling: 'allow', effects: ['post.send'] });
    await ctx.block(blocked);

    const result = await ctx.send(kind, to);

    expect({ result, sent: ctx.sent }).toStrictEqual({ result: 'denied', sent: [] });
  },
);

test.each<[string, string]>([
  ['the address itself', 'robin@bücher.example'],
  ['the address in capitals', 'ROBIN@BÜCHER.EXAMPLE'],
  ['a dot at its end', 'robin@bücher.example.'],
  ['the address with its domain in the xn-- form', 'robin@xn--bcher-kva.example'],
])(
  'it follows your rule for places you know when the place is written as %s',
  async (_title, to) => {
    const ctx = await setupTest();

    await ctx.allowKnown();
    await ctx.mark('robin@bücher.example');
    await ctx.send('address', to);

    await waitFor(() => {
      expect(ctx.sent).toStrictEqual([to]);
    });
  },
);

test.each<[string, string]>([
  ['the address with a plus part', 'robin+news@bücher.example'],
  ['someone else at the same domain', 'sam@bücher.example'],
])('it asks before a send to %s of a place you know', async (_title, to) => {
  const ctx = await setupTest();

  await ctx.allowKnown();
  await ctx.mark('robin@bücher.example');

  const result = await ctx.send('address', to);

  expect({ result, sent: ctx.sent }).toStrictEqual({ result: 'asked', sent: [] });
});

test('it asks before a send to a place you know when you have no rule for those', async () => {
  const ctx = await setupTest();

  await ctx.mark('robin@shop.example');

  const result = await ctx.send('address', 'robin@shop.example');

  expect(result).toBe('asked');
});

test('it refuses a send to several places when one of them is blocked', async () => {
  const ctx = await setupTest();

  await ctx.allowKnown();
  await ctx.mark('sam@shop.example');
  await ctx.block('robin@shop.example');

  const result = await ctx.send('address', 'sam@shop.example', 'Robin@shop.example');

  expect({ result, sent: ctx.sent }).toStrictEqual({ result: 'denied', sent: [] });
});

test('it takes an address with a name around it as no place you know, so the send asks', async () => {
  const ctx = await setupTest();

  await ctx.allowKnown();
  await ctx.mark('robin@shop.example');

  const result = await ctx.send('address', 'Robin <robin@shop.example>');

  expect(result).toBe('asked');
});

test('it sends to the plus form of a blocked address, which the block leaves out', async () => {
  const ctx = await setupTest();

  await ctx.writeRule({ name: 'post freely', ruling: 'allow', effects: ['post.send'] });
  await ctx.block('robin@shop.example');
  await ctx.send('address', 'robin+news@shop.example');

  await waitFor(() => {
    expect(ctx.sent).toStrictEqual(['robin+news@shop.example']);
  });
});

test('it goes ahead when you approve a card after you blocked its place, and refuses the next action', async () => {
  const ctx = await setupTest();

  await ctx.send('host', 'harbour.example');

  const card = await ctx.readCard();

  await ctx.block('harbour.example');

  const answered = await ctx.approve(card.questionID, card.version);

  await waitFor(() => {
    expect(ctx.sent).toStrictEqual(['harbour.example']);
  });

  const next = await ctx.send('host', 'harbour.example');

  expect({ answered, next }).toMatchObject({
    answered: { kind: 'done', value: { kind: 'answered' } },
    next: 'denied',
  });
});

test('it draws the card again, and marks nothing, when you block a place while its mark waits', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('places.mark', {
    places: [{ place: 'shop.example', why: 'You order here.' }],
  });

  const card = await ctx.readCard();

  await ctx.block('shop.example');

  const answered = await ctx.approve(card.questionID, card.version);
  const listed = await ctx.nixie.you.act('places.list', { covers: 'shop.example' });

  expect({ answered, listed }).toMatchObject({
    answered: { kind: 'done', value: { kind: 'stale' } },
    listed: { value: { places: [{ place: 'shop.example', level: 'blocked' }] } },
  });
});

test('it asks before the assistant marks a place known, and lets it block any place at once', async () => {
  const ctx = await setupTest();
  const marked = await ctx.assistant.act('places.mark', { places: [{ place: 'shop.example' }] });
  const blocked = await ctx.assistant.act('places.block', { place: 'ads.example' });

  expect([marked.kind, blocked.kind]).toStrictEqual(['asked', 'done']);
});

test('it marks a person known on one yes, so the next send to them goes out with no card', async () => {
  const ctx = await setupTest();

  await ctx.allowKnown();

  await ctx.assistant.act('places.mark', {
    places: [{ place: 'sam@garden.example' }, { place: 'shop.example' }],
  });

  const card = await ctx.readCard();

  await ctx.approve(card.questionID, card.version);

  const result = await ctx.send('address', 'sam@garden.example');

  await waitFor(() => {
    expect(ctx.sent).toStrictEqual(['sam@garden.example']);
  });

  expect(result).not.toBe('asked');
});

test("it marks with no card under a rule you approved for the assistant's marks", async () => {
  const ctx = await setupTest();

  const proposed = await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: { name: 'marking', ruling: 'allow', effects: ['places.mark'] },
  });

  invariant(proposed.kind === 'asked', `the rule write ended ${proposed.kind}`);

  const card = await ctx.readCard();

  await ctx.approve(card.questionID, card.version);

  const marked = await ctx.assistant.act('places.mark', { places: [{ place: 'shop.example' }] });

  expect(marked.kind).toBe('done');
});

test('it offers to mark the place known on a card, and takes the press', async () => {
  const ctx = await setupTest();

  await ctx.send('host', 'www.tickets.example');

  const card = await ctx.readCard();

  const pressed = await ctx.nixie.you.act('places.mark', {
    places: [{ place: 'tickets.example' }],
  });

  const listed = await ctx.nixie.you.act('places.list', {
    covers: 'www.tickets.example',
    detail: true,
  });

  expect({ detail: card.detail, pressed: pressed.kind, listed }).toMatchObject({
    detail: {
      offers: [
        {
          label: 'Mark tickets.example known',
          operation: 'places.mark',
          input: { places: [{ place: 'tickets.example' }] },
        },
      ],
    },
    pressed: 'done',
    listed: { value: { places: [{ place: 'tickets.example', level: 'known', addedBy: 'you' }] } },
  });
});
