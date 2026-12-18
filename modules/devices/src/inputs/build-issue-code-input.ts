import { z } from 'zod';
import type { DevicesOptions } from '../types.ts';
import { buildStrictInput } from './build-strict-input.ts';
import { clientActionID } from './device-inputs.ts';

export function buildIssueCodeInput(sessionKinds: DevicesOptions['sessionKinds']) {
  return buildStrictInput({
    clientActionID,
    kind: z
      .enum(sessionKinds, { error: `set kind to one of ${sessionKinds.join(', ')}` })
      .optional()
      .describe(`What the code signs in. Leave it out for ${sessionKinds[0]}.`),
  });
}
