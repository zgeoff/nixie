import { done, refuse } from '@heynixie/kernel';
import type { Operation } from '@heynixie/kernel';
import { z } from 'zod';
import { CALL_REFUSALS, describeCallRefusal } from '../refusals/call-refusals.ts';
import { CALLS_VALUES } from '../settings/build-calls-settings.ts';
import type { CallParts, CallsScope } from '../types.ts';
import { CALL_IMPACTS } from './call-impacts.ts';

const input = CALLS_VALUES.partial().strict();
const refusal = z.discriminatedUnion('kind', [CALL_REFUSALS.noVoice, CALL_REFUSALS.unsupported]);

const LABELS = {
  connectionID: 'Account',
  model: 'Model',
  voice: 'Voice',
  dollarsPerMinute: 'Dollars for a minute',
  doNotDisturb: 'Do not disturb',
  ringSeconds: 'Seconds a ring waits',
  reconnectLine: 'After a drop',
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
    check: async (given, tx) => {
      const current = await parts.settings.read(tx);

      const connectionID = given.connectionID ?? current.values.connectionID;

      const access =
        connectionID === undefined ? null : await speech.describe(tx.wired, connectionID);

      if (given.connectionID !== undefined && access?.origin === null) {
        return refuse({ kind: 'unsupported' } as const);
      }

      const service = access?.speaker ?? speech.suggestion;

      return given.voice === undefined || service.voices.includes(given.voice)
        ? undefined
        : refuse({ kind: 'no-voice' as const });
    },
    impact: async (given, tx) => {
      const target =
        given.connectionID === undefined
          ? null
          : await speech.describe(tx.wired, given.connectionID);

      return { ...CALL_IMPACTS.settles, uses: target?.uses ?? [] };
    },
    describe: async (given, tx) => {
      const before = await parts.settings.read(tx);

      const id = given.connectionID ?? before.values.connectionID;
      const target = id === undefined ? null : await speech.describe(tx.wired, id);

      const fields = Object.entries(given)
        .filter(([key]) => key !== 'connectionID')
        .map(([key, value]) => ({
          label: isLabelled(key) ? LABELS[key] : key,
          value: String(value),
        }));

      return {
        sentence: 'Change how calls work',
        fields: [
          ...(target === null
            ? []
            : [
                { label: 'Live speech', value: `${target.label} (${target.provider})` },
                { label: 'Destination', value: target.origin ?? 'Unavailable' },
              ]),
          ...fields,
        ],
        basis: JSON.stringify([before.values, target?.basis]),
      };
    },
    apply: async (tx, given) => {
      const before = await parts.settings.read(tx);

      const isNewModel =
        (given.model !== undefined && given.model !== before.values.model) ||
        (given.connectionID !== undefined && given.connectionID !== before.values.connectionID);

      // The price is that of one model, so another has none until the user says.
      await parts.settings.change(tx, {
        ...(isNewModel ? { dollarsPerMinute: null } : {}),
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
