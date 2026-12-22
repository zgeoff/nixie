import { expect, test } from 'bun:test';
import { buildFakeEncoderSession } from './build-fake-encoder-session.ts';

test('it encodes words of one meaning alike, and other words apart', async () => {
  const session = buildFakeEncoderSession({ meanings: { train: 1, rail: 1, boiler: 2 } });

  const [train, rail, boiler] = await session.encode(['train', 'Rail', 'boiler'], 'document');

  expect({ train, rail, isBoilerApart: boiler?.[16] === 0 }).toStrictEqual({
    train: rail,
    rail: train,
    isBoilerApart: true,
  });
});

test('it fails a text that holds the failing word', async () => {
  const session = buildFakeEncoderSession({ meanings: {}, failingWord: 'unreadable' });

  await expect(session.encode(['an unreadable note'], 'document')).rejects.toThrow(
    'the fake encoder could not read this text',
  );
});
