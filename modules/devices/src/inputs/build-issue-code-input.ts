import { z } from 'zod';
import type { DevicesOptions } from '../types.ts';
import { buildStrictInput } from './build-strict-input.ts';
import { clientActionID } from './device-inputs.ts';

export function buildIssueCodeInput(kinds: DevicesOptions['kinds']) {
  return buildStrictInput({
    clientActionID,
    kind: z
      .enum(kinds, { error: `set kind to one of ${kinds.join(', ')}` })
      .optional()
      .describe(`What the code signs in. Leave it out for ${kinds[0]}.`),
  });
}
