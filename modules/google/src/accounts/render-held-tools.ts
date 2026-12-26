import type { Permission } from '../types.ts';

const TOOL_NAMES = { gmail: 'gmail_', calendar: 'calendar_', drive: 'drive_' } as const;

// Which of the assistant's tools an account that doesn't work holds back, by how their names start.
export function renderHeldTools(granted: readonly Permission[]): string {
  const services = granted.flatMap((permission) =>
    permission === 'calendar-list' ? [] : TOOL_NAMES[permission],
  );

  const last = services.at(-1);

  if (last === undefined) {
    return 'It holds back no tool.';
  }

  const names = services.length === 1 ? last : `${services.slice(0, -1).join(', ')} and ${last}`;

  return `The ${names} tools don't work for it now.`;
}
