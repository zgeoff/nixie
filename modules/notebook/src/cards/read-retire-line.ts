import type { WiredRead } from '@heynixie/kernel';
import type { RetireDate } from '../inputs/find-retire-issue.ts';
import { readRetireDate } from '../retire/read-retire-date.ts';
import type { NotebookOptions } from '../types.ts';
import type { NoteLine } from './build-note-lines.ts';
import { formatCardTime } from './format-card-time.ts';

export async function readRetireLine(
  wired: WiredRead,
  options: Pick<NotebookOptions, 'readZone'>,
  input: RetireDate,
): Promise<readonly NoteLine[]> {
  const atMs = await readRetireDate(wired, options, input);

  if (atMs === undefined) {
    return [];
  }

  const zone = await options.readZone(wired);

  const value = atMs === null ? 'never' : formatCardTime(atMs, zone);

  return [{ label: 'Retires', value }];
}
