import { defineFeature, done } from '@heynixie/kernel';
import type { AnyFeature, Policy, PolicyInput, Ruling } from '@heynixie/kernel';
import { z } from 'zod';

export interface AskingFeature {
  readonly feature: AnyFeature;
  readonly policy: Policy;
}

// A synthetic garden feature whose plant operation widens access, with a policy that asks before
// each new planting and allows everything else: a conversion's stand-in for a rule the owner's
// rules ask about.
export function createAskingFeature(): AskingFeature {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: {},
    migrations: [],
  });

  const plant = kit.operation({
    input: z.object({ bed: z.string() }),
    output: z.object({}),
    description: 'Plants a bed.',
    describe: () => ({ sentence: 'Plant a bed.', fields: [] }),
    impact: () => ({ changesData: true, undoable: false, destinations: [], widensAccess: true }),
    apply: () => done({}),
  });

  return {
    feature: kit.feature({ operations: { 'garden.plant': plant } }),
    policy: askBeforePlanting,
  };
}

function askBeforePlanting(_wired: unknown, input: PolicyInput): Promise<Ruling> {
  const asks = input.operation === 'garden.plant' && input.check.kind === 'new';

  const ruling: Ruling = asks
    ? { kind: 'ask', reason: { text: 'ask before planting', credits: [] } }
    : { kind: 'allow', reason: { text: 'the owner allows it', credits: [] } };

  return Promise.resolve(ruling);
}
