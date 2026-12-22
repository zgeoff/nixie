import { SERVED_OPERATIONS } from './constants.ts';
import type { ClientObservations } from './types.ts';

// Returns one line when the origin serves no client page, and one when a signed-in device lacks an
// operation.
export function collectClientFailures(seen: ClientObservations): string[] {
  const failures: string[] = [];

  if (!seen.page.includes('<div id="root">')) {
    failures.push(`${seen.url} did not serve the web client's page: ${seen.page.slice(0, 200)}`);
  }

  const missing = SERVED_OPERATIONS.filter((operation) => !seen.operations.includes(operation));

  if (missing.length > 0) {
    failures.push(`a signed-in device did not list ${missing.join(', ')}`);
  }

  return failures;
}
