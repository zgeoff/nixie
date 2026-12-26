import { defineFeature } from '@heynixie/kernel';
import type { Scope } from '@heynixie/kernel';
import { threads } from '../threads.ts';
import type { Step, StepEnd } from '../types.ts';

export interface ScriptsScope extends Scope {
  readonly name: 'scripts';
  readonly tables: object;
  readonly subjects: 'scripts.script';
}

// A runner whose threads work under the permissions of the thread that started them, as a program does.
export function buildScripts(runStep: (step: Step<ScriptsScope>) => Promise<StepEnd | void>) {
  const kit = defineFeature<object>()({
    name: 'scripts',
    subjects: { script: { shortIDPrefix: 'spt', forget: 'plain' } },
    migrations: [],
    uses: { work: threads.runners.use<ScriptsScope>({ slots: 1, followsStarter: true, runStep }) },
  });

  return { feature: kit.feature({ operations: {} }), work: kit.uses.work };
}
