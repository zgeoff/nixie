import { expect, expectTypeOf, test } from 'bun:test';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { defineCapabilities } from './define-capabilities.ts';
import type { BroughtReach } from './to-brought-reach.ts';

interface PondOperations {
  readonly 'pond.feed': object;
  readonly 'pond.drain': object;
  readonly 'pond.open': object;
}

function setupTest() {
  return defineCapabilities<PondOperations>([])({
    'pond.feed': ['you', 'helpers'],
    'pond.drain': ['you'],
    'pond.open': ['sign-in'],
  });
}

test('it lists what each caller may ask for, in the order of the rows', () => {
  const capabilities = setupTest();
  const helpers = capabilities.for('helpers');

  expectTypeOf(helpers).toEqualTypeOf<readonly ('pond.feed' | BroughtReach)[]>();

  expect([capabilities.for('you'), helpers, capabilities.forKind('sign-in')]).toStrictEqual([
    ['pond.feed', 'pond.drain'],
    ['pond.feed'],
    ['pond.open'],
  ]);
});

test('it has nothing for a kind of thread that no row names', () => {
  const capabilities = setupTest();

  expect(capabilities.forKind('helprs')).toStrictEqual([]);
});

test('it types a row for every installed operation, and no row for any other', () => {
  const define = defineCapabilities<PondOperations>([]);
  const capabilities = setupTest();

  type Row = readonly ['you'];

  type Rows = Readonly<Record<keyof PondOperations, Row>>;

  type WithExtra = Parameters<typeof define<Rows & { readonly 'pond.skim': Row }>>[0];

  expectTypeOf<Rows>().toExtend<Parameters<typeof define>[0]>();
  expectTypeOf<Omit<Rows, 'pond.open'>>().not.toExtend<Parameters<typeof define>[0]>();
  expectTypeOf<WithExtra['pond.skim']>().toBeNever();

  expectTypeOf<Parameters<typeof capabilities.for>[0]>().toEqualTypeOf<
    'you' | 'helpers' | 'sign-in'
  >();

  expect(
    define({ 'pond.feed': [], 'pond.drain': [], 'pond.open': ['you'] }).for('you'),
  ).toStrictEqual(['pond.open']);
});

test('it gives what a feature brings to the callers its usableBy names, with no row for it', () => {
  const kit = defineFeature<object>()({ name: 'market', subjects: {}, migrations: [] });
  const market = kit.feature({ operations: {}, features: () => [], usableBy: ['you', 'helpers'] });

  const capabilities = defineCapabilities<Pick<PondOperations, 'pond.feed'>>([market])({
    'pond.feed': ['you', 'sign-in'],
  });

  expect({
    you: capabilities.for('you'),
    helpers: capabilities.forKind('helpers'),
    signIn: capabilities.for('sign-in'),
    rows: capabilities.rows,
    callers: capabilities.callers,
    bringers: capabilities.bringers,
  }).toStrictEqual({
    you: ['pond.feed', 'what market brings'],
    helpers: ['what market brings'],
    signIn: ['pond.feed'],
    rows: ['pond.feed'],
    callers: ['you', 'sign-in'],
    bringers: [{ name: 'market', usableBy: ['you', 'helpers'] }],
  });
});
