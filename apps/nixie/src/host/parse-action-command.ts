import type { HostAction } from '@heynixie/contract/host';

export const ACTION_COMMANDS = [
  'pause',
  'resume',
  'recovery',
  'task-pause',
  'task-resume',
  'task-stop',
] as const;

type ActionCommand = (typeof ACTION_COMMANDS)[number];

// The operation that each command runs.
const OPERATIONS = {
  pause: 'kernel.pause',
  resume: 'kernel.resume',
  recovery: 'threads.read-restored',
  'task-pause': 'kernel.pause',
  'task-resume': 'kernel.resume',
  'task-stop': 'tasks.stop',
} as const satisfies Readonly<Record<ActionCommand, string>>;

// Reads the command line of a command that acts on a running nixie, and returns null on a usage
// mistake: a word or a flag it doesn't take, or a task command with no ID.
export function parseActionCommand(
  command: ActionCommand,
  args: readonly string[],
): HostAction | null {
  const operation = OPERATIONS[command];
  const [id, ...rest] = args;

  if (!command.startsWith('task-')) {
    return args.length === 0 ? { operation, input: {} } : null;
  }

  if (id === undefined || id === '' || id.startsWith('-') || rest.length > 0) {
    return null;
  }

  return command === 'task-stop'
    ? { operation, input: { taskID: id } }
    : { operation, input: { only: { type: 'tasks.task', id } } };
}
