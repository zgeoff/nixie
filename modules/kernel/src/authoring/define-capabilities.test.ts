import { expect, expectTypeOf, test } from 'bun:test';
import { defineCapabilities } from './define-capabilities.ts';

interface PondOperations {
  readonly 'pond.feed': object;
  readonly 'pond.drain': object;
  readonly 'pond.open': object;
}

function setupTest() {
  return defineCapabilities<PondOperations>()({
    'pond.feed': ['you', 'tasks'],
    'pond.drain': ['you'],
    'pond.open': ['sign-in'],
  });
}

test('it lists what each caller may ask for, in the order of the rows', () => {
  const capabilities = setupTest();
  const tasks = capabilities.for('tasks');

  expectTypeOf(tasks).toEqualTypeOf<readonly 'pond.feed'[]>();

  expect([capabilities.for('you'), tasks, capabilities.forKind('sign-in')]).toStrictEqual([
    ['pond.feed', 'pond.drain'],
    ['pond.feed'],
    ['pond.open'],
  ]);
});

test('it has nothing for a kind of thread that no row names', () => {
  const capabilities = setupTest();

  expect(capabilities.forKind('taks')).toStrictEqual([]);
});

test('it types a row for every installed operation, and no row for any other', () => {
  const define = defineCapabilities<PondOperations>();
  const capabilities = setupTest();

  type Row = readonly ['you'];

  type Rows = Readonly<Record<keyof PondOperations, Row>>;

  type WithExtra = Parameters<typeof define<Rows & { readonly 'pond.skim': Row }>>[0];

  expectTypeOf<Rows>().toExtend<Parameters<typeof define>[0]>();
  expectTypeOf<Omit<Rows, 'pond.open'>>().not.toExtend<Parameters<typeof define>[0]>();
  expectTypeOf<WithExtra['pond.skim']>().toBeNever();

  expectTypeOf<Parameters<typeof capabilities.for>[0]>().toEqualTypeOf<
    'you' | 'tasks' | 'sign-in'
  >();

  expect(
    define({ 'pond.feed': [], 'pond.drain': [], 'pond.open': ['you'] }).for('you'),
  ).toStrictEqual(['pond.open']);
});

test('it takes one row for whatever a connected feature can do', () => {
  const capabilities = defineCapabilities<Pick<PondOperations, 'pond.feed'>>()({
    'pond.feed': ['you'],
    'connected.*': ['you', 'tasks'],
  });

  expect([capabilities.for('you'), capabilities.forKind('tasks')]).toStrictEqual([
    ['pond.feed', 'connected.*'],
    ['connected.*'],
  ]);
});
