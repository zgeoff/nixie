import type { ShownServer } from './types.ts';

// A tool refresh does not change which connection the owner chose.
export function hasConnectionChanged(
  original: ShownServer | null,
  current: ShownServer | null,
): boolean {
  return (
    original?.name !== current?.name ||
    original?.url !== current?.url ||
    original?.about !== current?.about ||
    original?.within !== current?.within ||
    original?.access !== current?.access ||
    original?.signIn?.clientID !== current?.signIn?.clientID ||
    original?.signIn?.isEnded !== current?.signIn?.isEnded ||
    original?.signIn?.scopes.join(' ') !== current?.signIn?.scopes.join(' ')
  );
}
