import type { ToolSpec } from '../types.ts';

// The tool every task gets, beside the ones its start names. Its thread fills the sender in.
export const TASK_MESSAGE_TOOL: ToolSpec = {
  name: 'tasks_message',
  operation: 'tasks.send',
  description:
    'Sends a message to another task by its ID, or to the main thread with to set to ' +
    'conversation. A running task reads it after its current turn, and by default wakes for it; ' +
    "set wake to false to leave it for the task's next turn. A task resting between runs of its " +
    'job reads it in its next run. Your final answer reaches the main thread anyway, so send a ' +
    'message only for what can not wait for it, such as a question. Messages passed back and ' +
    'forth without the owner are limited; past the limit, nixie keeps them from the main thread ' +
    'and wakes no task with them.',
  inputSchema: {
    type: 'object',
    properties: {
      to: {
        type: 'string',
        description: 'The ID of the task the message is for, or conversation for the main thread.',
      },
      text: { type: 'string', description: 'The message, up to 8000 characters.' },
      wake: {
        type: 'boolean',
        description: "false leaves the message for the task's next turn. Leave it out to wake it.",
      },
    },
    required: ['to', 'text'],
  },
};
