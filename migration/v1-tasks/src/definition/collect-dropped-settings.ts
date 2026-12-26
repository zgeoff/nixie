import { isRecord } from '@zgeoff/std';
import { toTexts } from './to-texts';

// The number that v1 stores for no limit.
const V1_NO_LIMIT = 1_000_000_000;

// The settings of a v1 task definition that change what its task does and that the import leaves out,
// each as a phrase for its report. A setting at v1's own default is left out.
export function collectDroppedSettings(form: Readonly<Record<string, unknown>>): string[] {
  const step = form['step'];
  const destinations = toTexts(form['destinations']);
  const capped = isRecord(form['maxCalls']) ? Object.keys(form['maxCalls']) : [];

  const limits = isRecord(form['limits'])
    ? Object.entries(form['limits'])
        .filter(([, limit]) => limit !== V1_NO_LIMIT)
        .map(([meter, limit]) => `${meter}: ${String(limit)}`)
    : [];

  return [
    ...(form['wakeable'] === true && form['context'] !== 'continuing'
      ? ['a message starting it between runs, since v2 keeps the message for its next start']
      : []),
    ...(form['wakeable'] === false && form['context'] === 'continuing'
      ? ['holding a message for its next run, since a message can start an ongoing v2 task at once']
      : []),
    ...(isRecord(step) ? [`the step file ${String(step['file'])}, which v2 never runs`] : []),
    ...(capped.length > 0
      ? [
          `its caps on the calls of ${capped.join(', ')} in a run, since v2 sets no cap on the calls of one task`,
        ]
      : []),
    ...(limits.length > 0
      ? [
          `its own limits on a task run (${limits.join(', ')}), since a task in v2 has no limit on turns or dollars`,
        ]
      : []),
    ...(destinations.length > 0
      ? [
          `the destinations ${destinations.join(', ')}, so what sends there follows your rules in v2, because the task comes over with no yes`,
        ]
      : []),
    ...(form['reportShape'] === undefined || form['reportShape'] === null
      ? []
      : ['the fields its report must hold, since a v2 report is plain text']),
  ];
}
