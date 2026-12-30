import type { Choices, FirstModel, ModelsValues } from '../types.ts';

// What everything runs on: what the user chose here, else what the deployment set up.
export function pickChoices(values: ModelsValues, first: FirstModel | null): Choices {
  return (
    values.choices ?? {
      conversation: first?.choice ?? null,
      task: null,
      small: null,
      taskModels: {},
      agentModels: {},
    }
  );
}
