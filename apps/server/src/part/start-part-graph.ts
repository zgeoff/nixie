import type { FeatureID } from '@heynixie/contract';
import { featureIDs } from '@heynixie/contract';
import { ignoreRejection } from '@zgeoff/std';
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
  const state = buildGraphState(order);
  const done = runParts(order, state, options);

  ignoreRejection(done, 'each caller of done or waitFor gets the failure');

  return {
    waitFor: (name) => state.getWaiter(name).promise,
    done,
  };
}

interface GraphState<Values> {
  readonly findStarted: <Name extends keyof Values>(
    name: Name,
  ) => { readonly value: Values[Name] } | undefined;
  readonly setStarted: <Name extends keyof Values>(name: Name, value: Values[Name]) => void;
  readonly getWaiter: <Name extends keyof Values>(name: Name) => PromiseWithResolvers<Values[Name]>;
}

function buildGraphState<Values>(order: readonly AnyPartDeclaration<Values>[]): GraphState<Values> {
  const started: { [Name in keyof Values]?: { readonly value: Values[Name] } } = {};
  const waiters: { [Name in keyof Values]?: PromiseWithResolvers<Values[Name]> } = {};

  const addWaiter = <Name extends keyof Values>(name: Name): PromiseWithResolvers<Values[Name]> => {
    const waiter = Promise.withResolvers<Values[Name]>();

    ignoreRejection(waiter.promise, 'each caller of done or waitFor gets the failure');

    waiters[name] = waiter;

    return waiter;
  };

  for (const declaration of order) {
    addWaiter(declaration.name);
  }

  return {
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
  const value = await declaration.start(buildPartReader(declaration, state));

  state.setStarted(declaration.name, value);
  state.getWaiter(declaration.name).resolve(value);
}

function buildPartReader<Values, Name extends keyof Values>(
  declaration: PartDeclaration<Values, Name>,
  state: GraphState<Values>,
): PartReader<Values> {
  const declared = new Set<keyof Values>([...declaration.needs, ...(declaration.uses ?? [])]);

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
