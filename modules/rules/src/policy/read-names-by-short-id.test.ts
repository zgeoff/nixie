import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startDeskHost } from '../test-utils/start-desk-host.ts';
import { readNamesByShortID } from './read-names-by-short-id.ts';
import type { NamedUse } from './read-names-by-short-id.ts';

// A desk with one mail account, which a rule's words call harbour.
async function setupTest() {
  const named: NamedUse[] = [];

  const desk = await startDeskHost({ readNamedUses: () => Promise.resolve(named) });
  const account = await desk.addAccount();

  named.push({ subject: { type: 'desk.account', id: account }, name: 'harbour' });

  const shortID = await desk.testHost.host.shortIDs.readShortID({
    type: 'desk.account',
    id: account,
  });

  invariant(shortID !== null, 'the account has a short ID');

  const assistant = desk.testHost.host.capability({ id: 'assistant', label: 'the assistant' }, [
    'rules.change',
    'rules.list-standing',
    'rules.propose-mandate',
  ]);

  const readSentence = async () => {
    const [card] = await desk.readCards();

    return card?.description.kind === 'drawn' ? card.description.value.sentence : null;
  };

  return { desk, assistant, shortID, readSentence };
}

test('it gives the names of each type by short ID, and keeps a type whose things have none', async () => {
  const shortIDs = new Map([['bed-1', 'bed_k3m9']]);

  const names = await readNamesByShortID(
    [
      { subject: { type: 'garden.bed', id: 'bed-1' }, name: 'herbs' },
      { subject: { type: 'garden.shed', id: 'shed-1' }, name: 'tools' },
    ],
    (subject) => Promise.resolve(shortIDs.get(subject.id) ?? null),
  );

  expect(names).toStrictEqual(
    new Map([
      ['garden.bed', new Map([['bed_k3m9', 'herbs']])],
      ['garden.shed', new Map<string, string>()],
    ]),
  );
});

test('it names a used thing on the card of a mandate', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('rules.propose-mandate', {
    title: 'Harbour mail',
    rules: [
      {
        ruling: 'allow',
        effects: ['desk.mail'],
        uses: [{ type: 'desk.account', in: [ctx.shortID] }],
      },
    ],
  });

  const sentence = await ctx.readSentence();

  expect(sentence).toBe('Allow desk.mail when every desk.account it uses is harbour.');
});

test('it names a used thing on the card of a new rule', async () => {
  const ctx = await setupTest();

  await ctx.assistant.act('rules.change', {
    kind: 'write',
    body: {
      name: 'harbour mail',
      ruling: 'deny',
      effects: ['desk.mail'],
      uses: [{ type: 'desk.account', in: [ctx.shortID] }],
    },
  });

  const sentence = await ctx.readSentence();

  expect(sentence).toContain('when it uses desk.account harbour');
});

test('it names a used thing in what the assistant may do without asking', async () => {
  const ctx = await setupTest();

  await ctx.desk.writeRule({ name: 'reads', ruling: 'allow', effects: ['rules.list-standing'] });

  await ctx.desk.writeRule({
    name: 'harbour mail',
    ruling: 'allow',
    effects: ['desk.mail'],
    uses: [{ type: 'desk.account', in: [ctx.shortID] }],
  });

  const listed = await ctx.assistant.act('rules.list-standing', {});

  expect(JSON.stringify(listed)).toContain('every `desk.account` it uses is `harbour`');
});
