import { expect, test } from 'bun:test';
import { createConceptEncoder } from './create-concept-encoder.ts';

test('it encodes texts that share a concept but no word along the same dimensions', async () => {
  const encoder = createConceptEncoder({ pets: ['dog', 'puppy'], food: ['soup'] });

  const [dog, puppies, soup, none] = await encoder.encode(
    ['a dog', 'Puppy', 'soup', 'rain'],
    'document',
  );

  expect(dog?.[0]).toBe(1);
  expect(puppies?.[0]).toBe(1);
  expect(soup?.[16]).toBe(1);
  expect(none?.every((value) => value === 0)).toBe(true);

  expect(encoder.calls.map((call) => call.kind)).toStrictEqual([
    'document',
    'document',
    'document',
    'document',
  ]);
});

test('it rejects every call after failWith, and works again after failWith(null)', async () => {
  const encoder = createConceptEncoder({});

  encoder.failWith('the model file is missing');

  expect(encoder.encode(['a'], 'query')).rejects.toThrow('the model file is missing');

  encoder.failWith(null);

  const encoded = await encoder.encode(['a'], 'query');

  expect(encoded).toHaveLength(1);
});
