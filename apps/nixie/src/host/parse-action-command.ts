import type { HostAction } from '@heynixie/contract/host';

const OPERATIONS = {
  pause: 'kernel.pause',
  resume: 'kernel.resume',
  recovery: 'threads.read-restored',
} as const;

type ActionCommand = keyof typeof OPERATIONS;

export const ACTION_COMMANDS = ['pause', 'resume', 'recovery'] as const;

export function parseActionCommand(
  command: ActionCommand,
  args: readonly string[],
): HostAction | null {
  return args.length === 0 ? { operation: OPERATIONS[command], input: {} } : null;
}
