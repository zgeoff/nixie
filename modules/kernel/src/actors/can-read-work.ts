import type { Viewer, WorkScope } from '../types.ts';
import { isSameWork } from './is-same-work.ts';

export function canReadWork(
  workerID: string,
  recorded: WorkScope | undefined,
  reader: Viewer,
): boolean {
  if (reader.work !== undefined) {
    return workerID === reader.actor.id && isSameWork(recorded, reader.work);
  }

  return recorded === undefined || recorded.audience.includes(reader.actor.id);
}
