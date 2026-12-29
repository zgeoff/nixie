import type { WiredTx } from '@heynixie/kernel';
import { collectHistoryImports } from './collect-history-imports.ts';
import { readLegacyTaskHistory } from './read-legacy-task-history.ts';
import type {
  ConvertedDestination,
  HistoryIdentity,
  LegacyTask,
  UpgradeHistoryPorts,
} from './types.ts';

interface TaskConversion {
  readonly task: LegacyTask;
  readonly identity: HistoryIdentity;
  readonly opensEventDestination: boolean;
  readonly sources: Parameters<typeof readLegacyTaskHistory>[2];
}

export async function writeConvertedHistory(
  wired: WiredTx,
  input: TaskConversion,
  ports: UpgradeHistoryPorts,
) {
  const history = await readLegacyTaskHistory(wired, input.task, input.sources);

  const imports = collectHistoryImports({ ...input, history, pickPosition: ports.pickPosition });

  const originals = new Map<string, ConvertedDestination>();

  let created: ConvertedDestination | null = null;

  for (const entry of imports) {
    const destination = await ports.writeHistory(wired, entry);

    if (entry.originalInboxID === null) {
      created = destination;
    } else {
      originals.set(entry.originalInboxID, destination);
    }
  }

  return { originals, created };
}
