import type { WorkScope } from '../types.ts';

export function isSameWork(saved: WorkScope | undefined, current: WorkScope | undefined): boolean {
  if (saved === undefined || current === undefined) {
    return saved === current;
  }

  return (
    saved.caller === current.caller &&
    saved.requesterID === current.requesterID &&
    saved.audience.length === current.audience.length &&
    saved.audience.every((id, index) => id === current.audience[index])
  );
}
