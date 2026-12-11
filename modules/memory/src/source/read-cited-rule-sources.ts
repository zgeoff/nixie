import type { Log } from '@heynixie/log/records';
import type { RuleSource } from '@heynixie/policy/rules';
import { readLogEntryRecord } from '../log/read-log-page';

// Where the content of the cited events came from, sorted and with no repeat, as a rule names a
// source. An event that log.read cannot open adds none, since the write refuses it.
export async function readCitedRuleSources(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  eventIDs: readonly number[],
): Promise<RuleSource[]> {
  const sources = await Promise.all(
    [...new Set(eventIDs)].map(async (eventID): Promise<RuleSource[]> => {
      const opened = await readLogEntryRecord(log, { sequence: eventID });

      if (opened === null) {
        return [];
      }

      if (opened.record.kind === 'task_message') {
        return ['task'];
      }

      if (opened.record.contentSource === 'owner') {
        return ['owner'];
      }

      if (opened.record.contentSource === 'owner_data') {
        return ['own_data'];
      }

      return opened.record.contentSource === 'untrusted' ? ['outside'] : [];
    }),
  );

  return [...new Set(sources.flat())].toSorted();
}
