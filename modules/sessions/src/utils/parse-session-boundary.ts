import type { SessionPoint } from '@heynixie/wire/guest';
import { sessionPointSchema } from '@heynixie/wire/guest';

export function parseSessionBoundary(boundary: string | null): SessionPoint | null {
  if (boundary === null) {
    return null;
  }

  try {
    return sessionPointSchema.parse(JSON.parse(boundary));
  } catch {
    return null;
  }
}
