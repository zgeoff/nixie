import type { PromptContexts, PromptEntry, PromptValues } from '../types.ts';

type TaskContext = PromptContexts['task'];

const taskPaths = [
  'persona',
  'owner.name',
  'task.name',
  'task.brief',
  'task.reportTargetSentence',
] as const;

// The brief reaches a task as its first message, so every turn of one task reads the same prompt.
export const taskPrompt: PromptEntry<TaskContext> = {
  paths: taskPaths,
  buildValues: buildTaskValues,
  parts: {
    persona: {
      text: '{{ persona }}',
      suffix: '\n\n',
      isShown: (context) => context.persona.trim() !== '',
    },
    frame: {
      text: `You are "{{ task.name }}", a task working for {{ owner.name }}.

You're running on your own, and nobody reads what you write between tool calls. When you've done what your brief asks, end your turn with a short summary: your final answer is your report.{{ task.reportTargetSentence }} A turn that ends with no text ends the task with no report.`,
      suffix: '\n\n',
    },
    inputs: { text: '', suffix: '\n\n' },
    instructions: { text: '', suffix: '\n\n' },
    safety: { text: '' },
  },
  template:
    '{{ parts.persona }}{{ parts.frame }}{{ parts.inputs }}{{ parts.instructions }}{{ parts.safety }}',
};

// A task's report always goes back to the conversation that started it, so the sentence that would
// name another target is empty; v1 overrides that read it still render.
function buildTaskValues(context: TaskContext): PromptValues<typeof taskPaths> {
  return {
    persona: context.persona.trim(),
    'owner.name': context.owner.name,
    'task.name': context.task.name,
    'task.brief': context.task.brief,
    'task.reportTargetSentence': '',
  };
}
