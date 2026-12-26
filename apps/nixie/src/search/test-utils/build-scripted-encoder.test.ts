import { expect, test } from 'bun:test';
import { buildScriptedEncoder } from './build-scripted-encoder.ts';

test('it puts texts that name the same topic on the same axis', async () => {
  const scripted = buildScriptedEncoder();

  const session = await scripted.encoder.open(new AbortController().signal);

  const [boiler, heating, other] = await session.encode(
    ['The boiler is booked', 'heating', 'a walk'],
    'document',
  );

  expect([boiler?.[0], heating?.[0], other?.[0], other?.[255]]).toStrictEqual([
    0.25, 0.25, 0, 0.25,
  ]);
});

test('it records each document it encodes, and no query', async () => {
  const scripted = buildScriptedEncoder();

  const session = await scripted.encoder.open(new AbortController().signal);

  await session.encode(['a walk'], 'document');
  await session.encode(['walk'], 'query');

  expect(scripted.encodedDocuments).toStrictEqual(['a walk']);
});

test('it records each session it opens and closes', async () => {
  const scripted = buildScriptedEncoder();

  const session = await scripted.encoder.open(new AbortController().signal);

  await session.close();

  expect(scripted.sessionEvents).toStrictEqual(['open', 'close']);
});

test('it refuses to open when told the model is missing', async () => {
  const scripted = buildScriptedEncoder({ open: 'throws' });

  await expect(scripted.encoder.open(new AbortController().signal)).rejects.toThrow(
    'the model folder is empty',
  );
});

test('it holds a document encode until released', async () => {
  const scripted = buildScriptedEncoder({ documents: 'held' });

  const session = await scripted.encoder.open(new AbortController().signal);

  const encoding = session.encode(['a walk'], 'document');

  await scripted.waitForHeldDocument();

  const before = [...scripted.encodedDocuments];

  scripted.releaseDocuments();

  await encoding;

  expect({ before, after: scripted.encodedDocuments }).toStrictEqual({
    before: [],
    after: ['a walk'],
  });
});

test('it releases the model only once a held encode ends', async () => {
  const held = buildScriptedEncoder({ documents: 'held' });

  const session = await held.encoder.open(new AbortController().signal);

  const encoding = session.encode(['the boiler cupboard'], 'document');

  await held.waitForHeldDocument();

  const closing = session.close();

  held.releaseDocuments();

  await encoding;
  await closing;

  expect(held.readEncodedAtRelease()).toStrictEqual(['the boiler cupboard']);
});

test('it fails its close when told to', async () => {
  const failing = buildScriptedEncoder({ close: 'throw' });

  const session = await failing.encoder.open(new AbortController().signal);

  await expect(session.close()).rejects.toThrow('the model would not release');
});
