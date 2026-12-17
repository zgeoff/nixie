import { expect, test } from 'bun:test';
import { parsePlainData } from './parse-plain-data.ts';

test('it copies plain JSON data and freezes every level', () => {
  const input = { crop: 'bean', rows: [1, 2, { depthCm: 3 }], note: null, sown: true };
  const parsed = parsePlainData(input);

  expect(parsed).toStrictEqual({ kind: 'valid', input });

  expect(parsed.kind === 'valid' && parsed.input !== input && Object.isFrozen(parsed.input)).toBe(
    true,
  );
});

test('it keeps the copy unchanged when the caller edits the original', () => {
  const input = { crop: 'bean', rows: [1] };
  const parsed = parsePlainData(input);

  input.crop = 'nettle';

  input.rows.push(2);

  expect(parsed).toStrictEqual({ kind: 'valid', input: { crop: 'bean', rows: [1] } });
});

test('it turns negative zero into zero', () => {
  expect(parsePlainData({ depthCm: -0 })).toStrictEqual({ kind: 'valid', input: { depthCm: 0 } });
});

test('it keeps a __proto__ key as an own field without changing the prototype', () => {
  const parsed = parsePlainData(JSON.parse('{"__proto__": {"polluted": true}}'));

  expect(parsed.kind === 'valid' && Object.getPrototypeOf(parsed.input) === Object.prototype).toBe(
    true,
  );

  expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false);
});

test.each([
  ['undefined', { crop: undefined }, '$.crop is a undefined'],
  ['a function', { crop: () => 'bean' }, '$.crop is a function'],
  ['a bigint', { count: 1n }, '$.count is a bigint'],
  ['NaN', { depthCm: Number.NaN }, '$.depthCm is not a finite number'],
  ['Infinity', [Number.POSITIVE_INFINITY], '$[0] is not a finite number'],
  ['a Date', { sownAt: new Date(0) }, '$.sownAt is not a plain object'],
  ['a Map', new Map(), '$ is not a plain object'],
  ['a hole in an array', Object.assign([], { 0: 1, 2: 3 }), '$[1] is a hole'],
])('it refuses %s', (_name, input, issue) => {
  expect(parsePlainData(input)).toStrictEqual({
    kind: 'invalid',
    issue: `send plain JSON data: ${issue}`,
  });
});

test('it refuses a value that refers back to itself', () => {
  const input: Record<string, unknown> = { crop: 'bean' };

  input['self'] = input;

  expect(parsePlainData(input)).toStrictEqual({
    kind: 'invalid',
    issue: 'send plain JSON data: $.self refers back to itself',
  });
});

test('it accepts the same object twice in different places', () => {
  const shared = { crop: 'bean' };

  expect(parsePlainData({ first: shared, second: shared })).toStrictEqual({
    kind: 'valid',
    input: { first: { crop: 'bean' }, second: { crop: 'bean' } },
  });
});

test('it refuses data nested deeper than 64 levels', () => {
  let input: unknown = 'seed';

  for (let level = 0; level < 65; level += 1) {
    input = [input];
  }

  expect(parsePlainData(input)).toMatchObject({
    kind: 'invalid',
    issue: expect.stringContaining('nests deeper than 64 levels'),
  });
});

test('it refuses an object whose getter throws', () => {
  const input = {
    get crop(): string {
      throw new Error('no crop today');
    },
  };

  expect(parsePlainData(input)).toStrictEqual({
    kind: 'invalid',
    issue: 'send plain JSON data: $ could not be read: no crop today',
  });
});
