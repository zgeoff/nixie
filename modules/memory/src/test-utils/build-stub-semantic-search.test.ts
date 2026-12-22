import { expect, test } from 'bun:test';
import { buildStubSemanticSearch } from './build-stub-semantic-search';

test('it encodes a query as the stub encoder does when no failure is set', async () => {
  const semantic = buildStubSemanticSearch([['sister', 'sibling']]);

  const [first, second] = await Promise.all([
    semantic.encoder.encode(['my sister'], 'query'),
    semantic.encoder.encode(['my sibling'], 'query'),
  ]);

  expect(first).toStrictEqual(second);
});

test('it rejects a query with the failure it is given', async () => {
  const failure = new Error('the encoder is down');

  const semantic = buildStubSemanticSearch([['sister']], failure);

  await expect(semantic.encoder.encode(['my sister'], 'query')).rejects.toBe(failure);
});

test('it encodes a document even when it is set to fail queries', async () => {
  const semantic = buildStubSemanticSearch([['sister']], new Error('the encoder is down'));

  const encoded = await semantic.encoder.encode(['my sister'], 'document');

  expect(encoded).toHaveLength(1);
});

test('it rejects a document with the failure it is given', async () => {
  const failure = new Error('the encoder is down');

  const semantic = buildStubSemanticSearch([['sister']], undefined, failure);

  await expect(semantic.encoder.encode(['my sister'], 'document')).rejects.toBe(failure);
});
