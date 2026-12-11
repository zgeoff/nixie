import type { DirectoryMark, PlaceKey } from '../place/types';
import type { DecisionPointOptions } from '../rule/make-decision-point';
import { makeDecisionPoint } from '../rule/make-decision-point';
import type { ReplayOptions } from '../rule/replay-decision';
import type { DecisionPoint, EffectDeclaration, PolicyInputs, RuleEntry } from '../types';

// An entry of the directory, with a short ID derived from its ID.
interface TestPlace {
  readonly id: string;
  readonly key: PlaceKey;
  readonly mark: DirectoryMark | null;
  readonly name?: string;
}

export interface TestDecisionPointOptions {
  readonly places?: readonly TestPlace[];
  readonly declaration?: EffectDeclaration | null;
  readonly rules?: readonly RuleEntry[];
  readonly inputs?: Partial<PolicyInputs>;
  readonly taskDestinations?: readonly string[];
}

export interface TestDecisionPoint {
  readonly decide: DecisionPoint;
  readonly replay: ReplayOptions;
}

export function buildTestDeclaration(
  overrides: Partial<EffectDeclaration> = {},
): EffectDeclaration {
  return {
    effects: ['send'],
    destinations: ['to'],
    amount: null,
    content: ['body'],
    results: {},
    ...overrides,
  };
}

export function buildTestDecisionPoint(options: TestDecisionPointOptions = {}): TestDecisionPoint {
  const declaration =
    options.declaration === undefined ? buildTestDeclaration() : options.declaration;

  const decisionOptions: DecisionPointOptions = {
    findDeclaration: () => declaration,
    readInputs: () =>
      Promise.resolve({
        rules: options.rules ?? [],
        places: (options.places ?? []).map((place) => ({
          placeID: place.id,
          shortID: `short-${place.id}`,
          key: place.key,
          mark: place.mark,
          name: place.name ?? null,
        })),
        tools: new Map(),
        ...options.inputs,
      }),
    readTaskDestinations: () => Promise.resolve(options.taskDestinations ?? []),
  };

  return { decide: makeDecisionPoint(decisionOptions), replay: decisionOptions };
}
