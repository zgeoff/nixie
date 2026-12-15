import { waitForSettled } from '@heynixie/async';
import type { FeatureID } from '@heynixie/contract';
import { featureIDs } from '@heynixie/contract';
import invariant from 'tiny-invariant';
import type { Contribution, Slot } from '../feature/create-slot';
import type { AnyPartDeclaration, PartDeclaration, PartGraph, PartReader } from '../types';
import { MissingPartError } from './missing-part-error';
import { PartNotStartedError } from './part-not-started-error';
import { planPartOrder } from './plan-part-order';
import { planParts } from './plan-parts';

export interface PartGraphOptions {
  readonly signal?: AbortSignal;

  // the features that are on; every feature when unset
  readonly features?: readonly FeatureID[];
}

export function startPartGraph<Values>(
  declarations: readonly AnyPartDeclaration<Values>[],
  options: PartGraphOptions = {},
): PartGraph<Values> {
  const plan = planParts(options.features ?? featureIDs, declarations);
  const order = planPartOrder(plan.parts, plan.leftOut);
  const state = buildGraphState(plan.parts);
  const done = runParts(order, state, options);

  void waitForSettled(done);

  return {
    waitFor: (name) => state.getWaiter(name).promise,
    done,
  };
}

interface GraphState<Values> {
  readonly publish: (name: keyof Values, slot: Slot, value: Contribution) => void;
  readonly collect: (slots: ReadonlySet<symbol>) => readonly Contribution[];
  readonly findStarted: <Name extends keyof Values>(
    name: Name,
  ) => { readonly value: Values[Name] } | undefined;
  readonly setStarted: <Name extends keyof Values>(name: Name, value: Values[Name]) => void;
  readonly getWaiter: <Name extends keyof Values>(name: Name) => PromiseWithResolvers<Values[Name]>;
}

function buildGraphState<Values>(order: readonly AnyPartDeclaration<Values>[]): GraphState<Values> {
  const outputs = new Map(order.map((part) => [part.name, new Map<symbol, Contribution[]>()]));

  const started: { [Name in keyof Values]?: { readonly value: Values[Name] } } = {};
  const waiters: { [Name in keyof Values]?: PromiseWithResolvers<Values[Name]> } = {};

  const addWaiter = <Name extends keyof Values>(name: Name): PromiseWithResolvers<Values[Name]> => {
    const waiter = Promise.withResolvers<Values[Name]>();

    void waitForSettled(waiter.promise);
    waiters[name] = waiter;

    return waiter;
  };

  for (const declaration of order) {
    addWaiter(declaration.name);
  }

  return {
    publish: (name, slot, value) => {
      const entries = outputs.get(name);

      invariant(entries);

      entries.set(slot.key, [...(entries.get(slot.key) ?? []), value]);
    },
    collect: (slots) =>
      [...outputs.values()].flatMap((entries) =>
        [...slots].flatMap((key) => entries.get(key) ?? []),
      ),
    findStarted: (name) => started[name],
    setStarted: (name, value) => {
      started[name] = { value };
    },
    getWaiter: (name) => {
      const waiter = waiters[name];

      if (waiter === undefined) {
        throw new MissingPartError('the caller', String(name));
      }

      return waiter;
    },
  };
}

async function runParts<Values>(
  order: readonly AnyPartDeclaration<Values>[],
  state: GraphState<Values>,
  options: PartGraphOptions,
): Promise<void> {
  try {
    for (const declaration of order) {
      options.signal?.throwIfAborted();

      await startPart(declaration, state);
    }
  } catch (error) {
    for (const declaration of order) {
      state.getWaiter(declaration.name).reject(error);
    }

    throw error;
  }
}

async function startPart<Values, Name extends keyof Values>(
  declaration: PartDeclaration<Values, Name>,
  state: GraphState<Values>,
): Promise<void> {
  const slots = new Set(
    [
      ...(declaration.consumes ?? []),
      ...(declaration.optional ?? []),
      ...(declaration.late ?? []),
    ].map((slot) => slot.key),
  );

  const value = await declaration.start(buildPartReader(declaration, state), () =>
    state.collect(slots),
  );

  for (const offer of declaration.offers ?? []) {
    state.publish(declaration.name, offer.slot, offer.project(value));
  }

  state.setStarted(declaration.name, value);
  state.getWaiter(declaration.name).resolve(value);
}

function buildPartReader<Values, Name extends keyof Values>(
  declaration: PartDeclaration<Values, Name>,
  state: GraphState<Values>,
): PartReader<Values> {
  const declared = new Set<keyof Values>([
    ...declaration.needs,
    ...(declaration.needsIfEnabled ?? []),
    ...(declaration.uses ?? []),
  ]);

  const requireDeclared = (name: keyof Values): void => {
    if (!declared.has(name)) {
      throw new MissingPartError(String(declaration.name), String(name));
    }
  };

  return {
    find: (name) => {
      requireDeclared(name);

      return state.findStarted(name)?.value ?? null;
    },
    get: (name) => {
      requireDeclared(name);

      const started = state.findStarted(name);

      if (started === undefined) {
        throw new PartNotStartedError(String(name));
      }

      return started.value;
    },
    waitFor: (name) => {
      requireDeclared(name);

      return state.getWaiter(name).promise;
    },
  };
}
