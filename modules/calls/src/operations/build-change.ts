import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import type { z } from 'zod';
import { CALL_REFUSALS, describeCallRefusal } from '../refusals/call-refusals.ts';
import { CALLS_VALUES } from '../settings/build-calls-settings.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { CALL_IMPACTS } from './call-impacts.ts';

const input = CALLS_VALUES.partial().strict();
const refusal = CALL_REFUSALS.noVoice;

const LABELS = {
  model: 'Model',
  voice: 'Voice',
  dollarsPerMinute: 'Dollars for a minute',
  doNotDisturb: 'Do not disturb',
  ringsInQuietHours: 'Rings in quiet hours',
  ringSeconds: 'Seconds a ring waits',
  ringsPerHour: 'Rings in an hour',
  reconnectLine: 'After a drop',
  allowanceLine: 'When the allowance is used up',
} as const satisfies Record<keyof typeof CALLS_VALUES.shape, string>;

// A call that is going on keeps the model, the voice and the price that it began with.
export function buildChange(
  parts: CallParts,
): Operation<
  CallsScope,
  z.infer<typeof input>,
  z.infer<typeof CALLS_VALUES>,
  z.infer<typeof refusal>
> {
  const speech = parts.options.speech;

  return {
    description:
      'Changes how calls work, such as the voice, do not disturb or what a minute costs.',
    input,
    output: CALLS_VALUES,
    refusal,
    describeRefusal: describeCallRefusal,
    check: (given) =>
      given.voice === undefined || speech.voices.includes(given.voice)
        ? undefined
        : refuse({ kind: 'no-voice' as const }),
    impact: () => CALL_IMPACTS.settles,
    describe: (given) => ({
      sentence: 'Change how calls work',
      fields: Object.entries(given).map(([key, value]) => ({
        label: isLabelled(key) ? LABELS[key] : key,
        value: String(value),
      })),
    }),
    apply: async (tx, given) => {
      const before = await parts.settings.read(tx);

      const isNewModel = given.model !== undefined && given.model !== before.values.model;

      // The price is that of one model, so another has none until the user says.
      const price = given.model === speech.defaults.model ? speech.defaults.dollarsPerMinute : null;

      await parts.settings.change(tx, {
        ...(isNewModel ? { dollarsPerMinute: price } : {}),
        ...given,
      });

      const after = await parts.settings.read(tx);

      return done(after.values);
    },
  };
}

function isLabelled(key: string): key is keyof typeof LABELS {
  return Object.hasOwn(LABELS, key);
}
