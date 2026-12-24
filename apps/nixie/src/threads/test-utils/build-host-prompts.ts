import type { QuotingText } from '@heynixie/agent';
import { instructions } from '@heynixie/instructions';
import type { CreateTasksOptions } from '@heynixie/tasks';

type RenderTask = CreateTasksOptions['renderSystem'];

const owner = { name: 'your human' };

// The prompts of the conversation and of each task, with the feature that keeps the user's own words in
// them. They are short stand-ins, unless the test asks for the app's own.
export function buildHostPrompts(hasOwnPrompts: boolean) {
  const instructing = instructions();

  const renderSession = (): Promise<QuotingText> => {
    const prompt = hasOwnPrompts
      ? instructing.renderSession({ owner, features: [] })
      : { text: 'You help your human.', sources: [] };

    return Promise.resolve(prompt);
  };

  const renderTask: RenderTask = (_wired, task) => {
    const prompt = hasOwnPrompts
      ? instructing.renderTask({
          owner,
          task: { name: task.name, brief: task.brief, restsBetweenRuns: task.isOngoing },
          hasPersona: task.context.persona,
        })
      : { text: `You are the task "${task.name}".`, sources: [] };

    return Promise.resolve(prompt);
  };

  return { feature: instructing.feature, renderSession, renderTask };
}
