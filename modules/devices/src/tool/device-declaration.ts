import type { JSONObject } from '@heynixie/log/records';
import type { Prepared } from '@heynixie/tools/definition';

export const deviceDeclaration = {
  destinations: [],
  amount: null,
  content: [],
} as const;

export const pageTools: ReadonlySet<string> = new Set([
  'device.region',
  'device.layout_restore',
  'widget.publish',
]);

// The initial call and each attempt use the same effects for the hosts the user was shown.
export function prepareDeviceDisplay(destinations: readonly string[]): Prepared {
  return destinations.length > 0 ? { destinations, effects: ['write', 'fetch'] } : { destinations };
}

export function prepareDevicePreview(input: JSONObject): Prepared {
  return input['save'] === true
    ? { destinations: [], effects: ['read', 'write'] }
    : { destinations: [] };
}
