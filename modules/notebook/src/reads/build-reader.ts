import type { ActionOrigin } from '@heynixie/kernel';
import type { NotebookOptions, Reader } from '../types.ts';

// Only the user can leave private notes out. Any other caller sees every note.
export function buildReader(
  options: Pick<NotebookOptions, 'isOwner'>,
  action: Pick<ActionOrigin, 'actor'>,
  showPrivate: boolean | undefined,
): Reader {
  const isOwner = options.isOwner(action.actor);

  return { isOwner, showsPrivate: !isOwner || showPrivate === true };
}
