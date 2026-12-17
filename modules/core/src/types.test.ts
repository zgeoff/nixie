import { expect, expectTypeOf, test } from 'bun:test';
import { operation } from './operation.ts';
import type {
  Feature,
  InputOf,
  Operation,
  OperationsOf,
  OutputOf,
  Plan,
  Policy,
  WriteTx,
} from './types.ts';

// Lint prefers an interface, which has no implicit index signature, so the operations map must
// accept one.
interface ShedOperations {
  readonly 'shed.lock': Operation<{ readonly door: string }, boolean>;
}

test('it accepts a feature whose operations are an interface fits the plan, the policy and the operations type', () => {
  const lock = operation({
    parse: (input: unknown) => ({ kind: 'valid' as const, input: { door: String(input) } }),
    run: () => true,
  });

  const shed: Feature<ShedOperations> = { name: 'shed', operations: { 'shed.lock': lock } };

  const policy: Policy<ShedOperations> = {
    'shed.lock': (call) =>
      call.input.door === 'front' ? { kind: 'allow' } : { kind: 'deny', reason: 'back door' },
  };

  const plan = (
    features: readonly [Feature<ShedOperations>],
  ): Pick<Plan<typeof features>, 'features' | 'policy'> => ({ features, policy });

  expectTypeOf<OperationsOf<[Feature<ShedOperations>]>>().toEqualTypeOf<ShedOperations>();

  expect(plan([shed]).features[0].name).toBe('shed');
});

test('it reads the input and output types of an operation', () => {
  expectTypeOf<InputOf<ShedOperations['shed.lock']>>().toEqualTypeOf<{ readonly door: string }>();
  expectTypeOf<OutputOf<ShedOperations['shed.lock']>>().toEqualTypeOf<boolean>();
});

test('#operation refuses a run that returns a promise', () => {
  interface AsyncSpec {
    readonly parse: (input: unknown) => { readonly kind: 'valid'; readonly input: number };
    readonly run: (tx: WriteTx, input: number) => Promise<number>;
  }

  expectTypeOf<AsyncSpec>().not.toExtend<
    Parameters<typeof operation<number, Promise<number>>>[0]
  >();

  expectTypeOf<Omit<AsyncSpec, 'run'> & { readonly run: () => number }>().toExtend<
    Parameters<typeof operation<number, number>>[0]
  >();
});

test('it refuses a run that takes a prepared value from an operation with no prepare', () => {
  interface UnpreparedSpec {
    readonly parse: (input: unknown) => { readonly kind: 'valid'; readonly input: string };
    readonly run: (tx: WriteTx, input: string, prepared: number) => number;
  }

  expectTypeOf<UnpreparedSpec>().not.toExtend<Operation<string, number, number>>();

  expectTypeOf<UnpreparedSpec>().not.toExtend<
    Parameters<typeof operation<string, number, number>>[0]
  >();

  expectTypeOf<
    UnpreparedSpec & { readonly prepare: (input: string) => Promise<number> }
  >().toExtend<Operation<string, number, number>>();
});

test('#operation infers the prepared type from prepare, and keeps prepare optional without one', () => {
  const measured = operation({
    parse: (input: unknown) => ({ kind: 'valid' as const, input: String(input) }),
    prepare: (input) => Promise.resolve(input.length),
    run: (_tx, _input, size) => size + 1,
  });

  const plain = operation({
    parse: (input: unknown) => ({ kind: 'valid' as const, input: String(input) }),
    run: (_tx, input) => input.length,
  });

  expectTypeOf(measured).toEqualTypeOf<Operation<string, number, number>>();
  expectTypeOf(plain).toEqualTypeOf<Operation<string, number>>();
});
