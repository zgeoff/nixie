import type { MomentCursor } from '../types.ts';

// The input's pattern already holds after to one of the two forms.
export function pickMomentCursor(after: string | undefined): MomentCursor {
  if (after === undefined) {
    return { kind: 'start' };
  }

  if (after.startsWith('r')) {
    return { kind: 'reflection', afterID: after.slice(1) };
  }

  const [seq, position] = after.split('.');

  return { kind: 'entry', after: { seq: Number(seq), position: Number(position ?? 0) } };
}
