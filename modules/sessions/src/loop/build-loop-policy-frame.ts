import type { LogRecord } from '@heynixie/log/records';
import { ruleSources } from '@heynixie/policy/rules';
import type { StepPolicyFrame } from '@heynixie/tools/definition';
import type { SessionStep } from '../types';
import { collectTurnRecords } from './collect-turn-records';

// A tool round may outlive the step that read the inbox. Follow only the input the turn actually
// received, including the sources of the events it saw in the opening and in each turn note.
export function buildLoopPolicyFrame(
  step: SessionStep,
  records: readonly LogRecord[],
): StepPolicyFrame {
  const sources = new Set<string>();

  let turnMessageSequence: number | null = null;

  for (const record of collectTurnRecords(records)) {
    if (
      (record.kind !== 'model.input_added' && record.kind !== 'model.transcript_opened') ||
      record.erasable.status !== 'readable'
    ) {
      continue;
    }

    const fields = record.erasable.fields;
    const names = fields['policySources'];

    if (Array.isArray(names)) {
      for (const name of names) {
        if (typeof name === 'string') {
          sources.add(name);
        }
      }
    }

    const owner = fields['ownerSequence'];

    if (typeof owner === 'number') {
      turnMessageSequence = owner;
    }
  }

  const known = ruleSources.filter((name) => sources.has(name)).toSorted();

  if (step.run.frame.kind === 'task') {
    const run = step.input.run?.opened;

    return {
      context: 'task',
      definitionID: run?.definitionID ?? null,
      definitionHash: run?.definitionHash ?? null,
      turnMessageSequence: null,
      sources: known,
    };
  }

  return { context: 'conversation', definitionID: null, turnMessageSequence, sources: known };
}
