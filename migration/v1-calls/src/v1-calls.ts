import type {
  ConversionItem,
  ConversionReport,
  ConversionSession,
  FeatureImporter,
  V1Source,
} from '@heynixie/v1-import/extension';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { collectCallsChanges } from './collect-calls-changes.ts';
import { readV1VoiceFiles } from './read-v1-voice-files.ts';
import type { V1CallsFiles } from './read-v1-voice-files.ts';

const TABLE = 'call_do_not_disturb';
const switchRow = z.object({ is_on: z.literal([0, 1]) });

// v1's table holds one row at most.
const switchRows = z.array(switchRow).max(1);

// Sets how calls work as v1 had it, as the owner. It brings no key.
export function v1Calls(files: V1CallsFiles): FeatureImporter {
  return {
    name: 'calls',
    tables: [TABLE],
    check: (source) => {
      const refusals = switchRows.safeParse(readSwitch(source)).success
        ? []
        : [
            {
              code: 'v1-do-not-disturb-unreadable',
              detail:
                'v1 holds a do not disturb switch that the import cannot read. Restore the v1 data from a backup taken by v1, and import again.',
            },
          ];

      return Promise.resolve(refusals);
    },
    run: () => Promise.resolve({ counts: {}, accounted: {}, excluded: [] }),
    convert: (source, session) => runConversion(source, session, files),
    verify: () => Promise.resolve([]),
  };
}

function readSwitch(source: V1Source): unknown {
  return source.all('select is_on from call_do_not_disturb');
}

async function runConversion(
  source: V1Source,
  session: ConversionSession,
  files: V1CallsFiles,
): Promise<ConversionReport> {
  const switched = switchRows.parse(readSwitch(source)).at(0);

  const voice = await readV1VoiceFiles(files);

  const plan = collectCallsChanges({
    ...voice,
    isDoNotDisturbOn: switched === undefined ? null : switched.is_on === 1,
  });

  const applied: ConversionItem[] = [];
  const pending: ConversionItem[] = [];
  const unrepresentable: ConversionItem[] = [...plan.unrepresentable];
  const accounted = { imported: 0, skipped: 0, pending: 0, unrepresentable: 0 };

  for (const change of plan.changes) {
    const isRow = 'doNotDisturb' in change.input;

    const result = await session.act('owner', 'calls.change', change.input);

    const end = match(result)
      .with({ kind: 'done' }, () => {
        applied.push({ what: change.what, detail: 'set as v1 had it' });

        return 'imported' as const;
      })
      .with({ kind: 'asked' }, () => {
        pending.push({ what: change.what, detail: 'waits for the owner to approve it' });

        return 'pending' as const;
      })
      .with({ kind: 'refused' }, { kind: 'denied' }, { kind: 'invalid' }, (failed) => {
        unrepresentable.push({ what: change.what, detail: failed.detail });

        return 'unrepresentable' as const;
      })
      .exhaustive();

    accounted[end] += isRow ? 1 : 0;
  }

  if (voice.voice !== null) {
    pending.push({
      what: 'calls.connect',
      detail: 'the import brings no key: connect the speech service on the Calls page',
    });
  }

  return {
    applied,
    pending,
    unrepresentable,
    accounted: { [TABLE]: { kind: 'rows', ...accounted } },
  };
}
