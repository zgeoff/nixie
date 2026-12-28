import { SERVED_OPERATIONS } from './constants.ts';
import type { ClientObservations } from './types.ts';

export function collectClientFailures(
  seen: ClientObservations & { readonly browserOperations?: readonly string[] },
): string[] {
  const failures = [...seen.pageFailures];

  const browser = SERVED_OPERATIONS.filter(
    (operation) => seen.browserOperations?.includes(operation) === false,
  );

  const device = SERVED_OPERATIONS.filter((operation) => !seen.operations.includes(operation));
  const browserOnly = browser.filter((operation) => !device.includes(operation));
  const deviceOnly = device.filter((operation) => !browser.includes(operation));
  const both = browser.filter((operation) => device.includes(operation));

  if (browserOnly.length > 0) {
    failures.push(`the signed-in browser did not list ${browserOnly.join(', ')}`);
  }

  if (deviceOnly.length > 0) {
    failures.push(`a signed-in device did not list ${deviceOnly.join(', ')}`);
  }

  if (both.length > 0) {
    failures.push(`neither the signed-in browser nor the device listed ${both.join(', ')}`);
  }

  return failures;
}
