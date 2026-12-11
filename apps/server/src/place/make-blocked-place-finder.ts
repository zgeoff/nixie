import { readSnapshotPolicy } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import type { RuleEntry } from '@heynixie/policy/rules';
import { findBlockingRule } from '@heynixie/policy/rules';
import invariant from 'tiny-invariant';

// Finds the ID of the deny rule, with destinations only, that the call's snapshot holds and whose
// destinations cover a URL's host, for a fetch no decision point sees, such as a redirect hop, and
// for the page that a capture shows. It reads the snapshot once per call.
export function makeBlockedPlaceFinder(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
): (callSequence: number) => (url: string) => Promise<string | null> {
  return (callSequence) => {
    let held: Promise<readonly RuleEntry[]> | null = null;

    return async (url) => {
      held ??= readCallRules(log, callSequence);

      const rules = await held;

      return findBlockingRule(rules, url, log.writer.clock.now());
    };
  };
}

async function readCallRules(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  callSequence: number,
): Promise<readonly RuleEntry[]> {
  const [entry] = await readRecords(log, { afterSequence: callSequence - 1, limit: 1 });

  invariant(entry?.record.sequence === callSequence, 'the call has its record before it runs');

  const read = await readSnapshotPolicy(log.writer.db, entry.record.definitions.snapshotHash);

  return read.rules;
}
