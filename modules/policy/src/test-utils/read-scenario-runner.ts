import { makeDecisionPoint } from '../rule/make-decision-point';
import type { Effect, EffectDeclaration, RuleEntry, RuleSource } from '../types';
import { readStarterRules } from './read-starter-rules';

export interface ScenarioStep {
  readonly tool: string;
  readonly args?: Readonly<Record<string, unknown>>;
  readonly context: 'conversation' | 'task';

  // the definition ID of a task run
  readonly task?: string;

  readonly toolList?: readonly string[];

  // the time of the call in epoch milliseconds; the scenarios start at one fixed instant
  readonly at?: number;
  readonly sources?: readonly RuleSource[];
}

export const scenarioStartMs = 1_794_550_000_000;

interface ScenarioOptions {
  readonly extraRules?: readonly RuleEntry[];

  // starter rules that a deployment seeded before the rule existed does not hold, by ID
  readonly withoutRules?: readonly string[];
}

// Runs scripted calls through the real decision point, and reports each as one line, with the
// starter rules in force, the owner known by the destination `owner` and a partner as a known
// contact.
export function readScenarioRunner(options: ScenarioOptions = {}) {
  const withoutRules = options.withoutRules ?? [];

  const rules = [
    ...readStarterRules().filter((entry) => !withoutRules.includes(entry.id)),
    ...(options.extraRules ?? []),
  ];

  const decide = makeDecisionPoint({
    findDeclaration: (tool) => findScenarioDeclaration(tool),
    readInputs: () =>
      Promise.resolve({
        rules,
        places: [
          {
            placeID: 'owner',
            shortID: 'owner',
            key: { kind: 'raw', value: 'owner' },
            mark: 'self',
            name: null,
          },
          {
            placeID: 'contact-1',
            shortID: 'contact-1',
            key: { kind: 'address', address: 'partner@example.com' },
            mark: 'known',
            name: null,
          },
          {
            placeID: 'contact-2',
            shortID: 'contact-2',
            key: { kind: 'address', address: 'sam@example.com' },
            mark: 'known',
            name: 'Sam',
          },
        ],
        tools: new Map(),
      }),
    readTaskDestinations: () => Promise.resolve([]),
  });

  const run = async (step: ScenarioStep): Promise<string> => {
    const declaration = findScenarioDeclaration(step.tool);
    const args = step.args ?? {};

    const destinations = (declaration?.destinations ?? []).flatMap((name) =>
      collectDestinationValues(args[name]).map((value) => ({ value })),
    );

    const result = await decide({
      tool: step.tool,
      toolList: step.toolList ?? [step.tool],
      context: step.context,
      definitionID: step.task ?? null,
      args,
      destinations,
      sources: step.sources ?? ['own_data'],
      at: step.at ?? scenarioStartMs,
      turnMessageSequence: null,
      onBehalfOf: [],
      snapshot: 'snapshot-1',
    });

    const cause = 'cause' in result.decision ? ` (${result.decision.cause})` : '';

    return `${step.tool}: ${result.decision.outcome} at stage ${result.decision.stage}${cause}`;
  };

  return {
    run,
    runAll: (steps: readonly ScenarioStep[]) => Promise.all(steps.map((step) => run(step))),
  };
}

// The tools of the scripted scenarios, each with the effects its declaration holds.
const scenarioTools: ReadonlyMap<string, readonly [readonly Effect[], readonly string[]]> = new Map(
  [
    ['search.web', [['fetch'], []]],
    ['web.fetch', [['fetch'], []]],
    ['mail.search', [['read'], []]],
    ['mail.read', [['read'], []]],
    ['mail.label', [['write'], []]],
    ['mail.archive', [['write'], []]],
    ['mail.trash', [['write'], []]],
    ['mail.purge', [['delete'], []]],
    ['mail.draft', [['write'], []]],
    ['mail.send', [['send'], ['to', 'cc']]],
    ['mail.reply', [['send'], ['to']]],
    ['calendar.list', [['read'], []]],
    ['calendar.invite', [['send'], ['attendees']]],
    ['booking.reserve', [['send'], ['venue']]],
    ['shop.buy', [['spend'], ['merchant']]],
    ['notes.write', [['note'], []]],
    ['notify.owner', [['note'], ['to']]],
    ['job.create', [['schedule'], []]],
    ['home.lights', [['device'], []]],
    ['rules.add', [['policy_widen'], []]],
    ['device.add_package', [['install_package'], ['registry']]],
    ['memory.remember', [['memory_write'], []]],
    ['memory.edit', [['memory_write'], []]],
    ['memory.retire', [['memory_write'], []]],
    ['memory.pin', [['memory_write'], []]],
    ['memory.retopic', [['memory_write'], []]],
  ],
);

function findScenarioDeclaration(tool: string): EffectDeclaration | null {
  const entry = scenarioTools.get(tool);

  if (entry === undefined) {
    return null;
  }

  return {
    effects: entry[0],
    destinations: entry[1],
    amount: tool === 'shop.buy' ? 'amount' : null,
    content: [],
    results: {},
  };
}

function collectDestinationValues(value: unknown): readonly string[] {
  if (typeof value === 'string') {
    return [value];
  }

  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : [];
}
