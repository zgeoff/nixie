import { expect, test } from 'bun:test';
import { buildMeaningEncoder } from './build-meaning-encoder.ts';

test('it encodes texts that share a meaning alike, and records what it read', async () => {
  const meaning = buildMeaningEncoder({ train: 1, railway: 1 });

  const session = await meaning.encoder.open(new AbortController().signal);
  const [train, railway] = await session.encode(['the train', 'a railway'], 'document');

  expect({
    isAlike: train?.join(',') === railway?.join(','),
    encoded: meaning.encoded,
    opens: meaning.readOpens(),
  }).toStrictEqual({
    isAlike: true,
    encoded: [
      { text: 'the train', kind: 'document' },
      { text: 'a railway', kind: 'document' },
    ],
    opens: 1,
  });
});
