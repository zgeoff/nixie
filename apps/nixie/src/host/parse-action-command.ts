import { parseArgs } from 'node:util';
import type { HostAction } from '@heynixie/contract/host';

export const ACTION_COMMANDS = [
  'pause',
  'resume',
  'recovery',
  'task-list',
  'task-pause',
  'task-resume',
  'task-stop',
  'task-raise',
] as const;

type ActionCommand = (typeof ACTION_COMMANDS)[number];

// The operation that each command runs.
const OPERATIONS = {
  pause: 'kernel.pause',
  resume: 'kernel.resume',
  recovery: 'threads.read-restored',
  'task-list': 'tasks.list',
  'task-pause': 'kernel.pause',
  'task-resume': 'kernel.resume',
  'task-stop': 'tasks.stop',
  'task-raise': 'tasks.raise-limits',
} as const satisfies Readonly<Record<ActionCommand, string>>;

// Reads the command line of a command that acts on a running nixie, and returns null on a usage
// mistake: a word or a flag it doesn't take, or a task command with no ID.
export function parseActionCommand(
  command: ActionCommand,
  args: readonly string[],
): HostAction | null {
  const operation = OPERATIONS[command];

  if (command === 'task-raise') {
    const input = parseRaise(args);

    return input === null ? null : { operation, input };
  }

  const [id, ...rest] = args;

  if (!command.startsWith('task-') || command === 'task-list') {
    return args.length === 0 ? { operation, input: {} } : null;
  }

  if (id === undefined || id === '' || id.startsWith('-') || rest.length > 0) {
    return null;
  }

  return command === 'task-stop'
    ? { operation, input: { taskID: id } }
    : { operation, input: { only: { type: 'tasks.task', id } } };
}

function parseRaise(args: readonly string[]): HostAction['input'] | null {
  let parsed: ReturnType<typeof parseRaiseFlags>;

  try {
    parsed = parseRaiseFlags(args);
  } catch {
    return null;
  }

  const [taskID, ...rest] = parsed.positionals;
  const turns = parsed.values.turns;
  const dollars = parsed.values.dollars;

  const hasLimits =
    (turns !== undefined || dollars !== undefined) &&
    (turns === undefined || /^[1-9]\d{0,8}$/u.test(turns)) &&
    (dollars === undefined || /^\d{1,9}(?:\.\d{1,2})?$/u.test(dollars));

  if (taskID === undefined || taskID === '' || rest.length > 0 || !hasLimits) {
    return null;
  }

  return {
    taskID,
    ...(turns === undefined ? {} : { turns: Number(turns) }),
    ...(dollars === undefined ? {} : { dollars: Number(dollars) }),
  };
}

function parseRaiseFlags(args: readonly string[]) {
  return parseArgs({
    args: [...args],
    options: { turns: { type: 'string' }, dollars: { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
}
