import type { Log } from '@heynixie/log/records';
import type { ActionRiskClass, ActionsTables } from '../types';
import { buildCancelledCheck } from './build-cancelled-check';
import { readActionFacts } from './read-action-facts';

// An action that waits for its owner's fresh tap, with what the owner needs to see to give it
export interface TapHeldAction {
  readonly actionID: string;
  readonly taskID: string;
  readonly tool: string;
  readonly effects: readonly string[];
  readonly destinations: readonly string[];
  readonly fields: Readonly<Record<string, string>>;
  readonly riskClass: ActionRiskClass;
}

// The actions held for a fresh tap, oldest first. A stop of the task cancels one that has not started.
export async function readTapHeldActions(log: Log): Promise<readonly TapHeldAction[]> {
  const rows = await log.writer.db
    .$extendTables<ActionsTables>()
    .selectFrom('actions')
    .selectAll()
    .where('is_tap_held', '=', 1)
    .where((eb) => eb.not(buildCancelledCheck(eb)))
    .orderBy('updated_sequence')
    .execute();

  const held: TapHeldAction[] = [];

  for (const row of rows) {
    const facts = await readActionFacts(log, row);

    held.push({
      actionID: row.action_id,
      taskID: row.task_id,
      tool: row.tool,
      effects: facts.effects,
      destinations: facts.destinations,
      fields: facts.fields,
      riskClass: row.risk_class,
    });
  }

  return held;
}
