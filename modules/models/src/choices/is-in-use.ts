import type { ModelChoice } from '@heynixie/agent';
import type { Choices } from '../types.ts';

// Whether the user's choices still name the model at that provider.
export function isInUse(choices: Choices, model: Pick<ModelChoice, 'provider' | 'model'>): boolean {
  const chosen = [
    choices.conversation,
    choices.task,
    choices.small,
    ...Object.values(choices.taskModels).map((taskModel) => taskModel.choice),
    ...Object.values(choices.agentModels).map((named) => named.choice),
  ];

  return chosen.some(
    (choice) => choice?.provider === model.provider && choice.model === model.model,
  );
}
