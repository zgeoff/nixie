import { expect, expectTypeOf, test } from 'bun:test';
import { z } from 'zod';
import { done } from '../authoring/done.ts';
import type {
  AnyScope,
  Impact,
  InputOf,
  KernelOperations,
  Operation,
  OperationsOf,
  OutputOf,
  SubjectDecls,
  WiredTx,
} from '../types.ts';
import { defineFeature } from './define-feature.ts';
import { wiredKey } from './wired-key.ts';

function setupTest() {
  const kit = defineFeature<{ readonly garden_beds: { bed_id: string } }>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed', forget: 'plain' } },
    migrations: [],
  });

  return { kit };
}

test('it takes a subject only when it says what a forget of it means', () => {
  interface Bed {
    readonly shortIDPrefix: 'bed';
  }

  expectTypeOf<{ readonly bed: Bed }>().not.toExtend<SubjectDecls>();
  expectTypeOf<{ readonly bed: Bed & { readonly forget: 'widens' } }>().toExtend<SubjectDecls>();
});

test('it refuses a port call when the feature is not installed', () => {
  const ctx = setupTest();
  const water = ctx.kit.port((_tx, bedID: string) => Promise.resolve(bedID));

  const wired: WiredTx = {
    [wiredKey]: 'write',
    hasFeature: () => false,
    readInstalled: () => ({ operations: [], subjectTypes: new Set(), works: new Set() }),
  };

  expect(() => water(wired, 'bed-1')).toThrowWithMessage(Error, /garden feature is not installed/u);
});

test('#operation refuses an apply that takes a prepared value from an operation with no prepare', () => {
  const kit = defineFeature<Record<string, never>>()({
    name: 'shed',
    subjects: { door: { shortIDPrefix: 'dor', forget: 'plain' } },
    migrations: [],
  });

  interface Scope {
    readonly name: 'shed';
    readonly tables: Record<string, never>;
    readonly subjects: 'shed.door';
  }

  type Definition = Parameters<typeof kit.operation<{ door: string }, boolean, never, number>>[0];

  type Prepared = Operation<Scope, { door: string }, boolean, never, number>;

  expectTypeOf<Omit<Prepared, 'prepare'>>().not.toExtend<Definition>();
  expectTypeOf<Prepared & Pick<Required<Prepared>, 'prepare'>>().toExtend<Definition>();
});

test('#operation types the input and output of an operation from its schemas', () => {
  const ctx = setupTest();

  const sow = ctx.kit.operation({
    description: 'Sows a bed.',
    input: z.object({ crop: z.string() }),
    output: z.object({ bedID: z.string() }),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: (input) => ({ sentence: `Sow ${input.crop}.`, fields: [] }),
    apply: () => done({ bedID: 'bed-1' }),
  });

  expectTypeOf<InputOf<typeof sow>>().toEqualTypeOf<{ crop: string }>();
  expectTypeOf<OutputOf<typeof sow>>().toEqualTypeOf<{ bedID: string }>();
});

test('#operation infers the prepared value from prepare, and leaves it undefined without one', () => {
  const ctx = setupTest();

  const base = {
    description: 'Measures a bed.',
    input: z.object({ name: z.string() }),
    output: z.number(),
    impact: () => ({ changesData: false, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Measure a bed.', fields: [] }),
  };

  const measured = ctx.kit.operation({
    ...base,
    prepare: (input) => Promise.resolve(input.name.length),
    apply: (_tx, _input, size) => done(size + 1),
  });

  const plain = ctx.kit.operation({ ...base, apply: (_tx, input) => done(input.name.length) });

  type GardenOperation<Prepared> = Operation<
    GardenScope,
    { name: string },
    number,
    never,
    Prepared
  >;

  expectTypeOf(measured).toEqualTypeOf<GardenOperation<number>>();
  expectTypeOf(plain).toEqualTypeOf<GardenOperation<undefined>>();
});

test('#feature gives the host the operations it declares, beside the kernel operations', () => {
  const ctx = setupTest();

  const lock = ctx.kit.operation({
    description: 'Locks the garden gate.',
    input: z.object({ gate: z.string() }),
    output: z.boolean(),
    impact: () => ({ changesData: true, undoable: true, destinations: [], widensAccess: false }),
    describe: () => ({ sentence: 'Lock the gate.', fields: [] }),
    apply: () => done(true),
  });

  const garden = ctx.kit.feature({ operations: { 'garden.lock': lock } });

  expectTypeOf<OperationsOf<[typeof garden]>>().toEqualTypeOf<
    { readonly 'garden.lock': typeof lock } & KernelOperations
  >();

  expect(Object.keys(garden.operations)).toStrictEqual(['garden.lock']);
});

type AnyShape = Operation<AnyScope, unknown, unknown>;

test('#operation takes no send that leaves out what a call uses or what it costs', () => {
  type Sending = Extract<AnyShape, { readonly send: object }>;

  type Told = Awaited<ReturnType<Sending['impact']>>;

  expectTypeOf<Impact>().not.toExtend<Told>();
  expectTypeOf<Impact & { readonly uses: [] }>().not.toExtend<Told>();
  expectTypeOf<Impact & { readonly price: 0 }>().not.toExtend<Told>();
  expectTypeOf<Impact & { readonly uses: []; readonly price: null }>().toExtend<Told>();
});

test('#operation lets one that sends nothing leave out both', () => {
  type Quiet = Exclude<AnyShape, { readonly send: object }>;

  expectTypeOf<Impact>().toExtend<Awaited<ReturnType<Quiet['impact']>>>();
});

interface GardenScope {
  readonly name: 'garden';
  readonly tables: { readonly garden_beds: { bed_id: string } };
  readonly subjects: 'garden.bed';
}
