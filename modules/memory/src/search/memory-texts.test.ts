import { expect, test } from 'bun:test';
import { MEMORY_TEXTS } from './memory-texts.ts';

test('it gives the text and labels for words, and the text alone for meaning', () => {
  const payload = {
    body: {
      text: 'Wrap the pump',
      gist: 'the pump in winter',
      topic: 'home/garden',
      triggers: ['first frost'],
      subject: 'shared',
      untilMs: null,
      sources: [],
    },
  };

  const texts = MEMORY_TEXTS.declarations.map((declaration) => [
    declaration.keywords?.(payload, {}),
    declaration.vectors?.(payload, {}),
  ]);

  const both = ['Wrap the pump\nthe pump in winter\nhome/garden\nfirst frost', 'Wrap the pump'];

  expect(texts).toStrictEqual([both, both]);
});

test('it empties the entry of an item whose version it cannot read', () => {
  const payload = { body: { text: 4 } };

  const texts = MEMORY_TEXTS.declarations.map((declaration) => [
    declaration.keywords?.(payload, {}),
    declaration.vectors?.(payload, {}),
  ]);

  expect(texts).toStrictEqual([
    [[], []],
    [[], []],
  ]);
});
