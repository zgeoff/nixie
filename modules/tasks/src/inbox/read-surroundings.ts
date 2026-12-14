import type { Log } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { conversationTaskID } from '../utils/conversation-task-id';
import { surroundingsCodec } from './surroundings-codec';

export async function readSurroundings(
  log: Pick<Log, 'writer' | 'deploymentKey'>,
  through?: number,
) {
  const [latest] = await readRecords(log, {
    afterSequence: 0,
    ...(through === undefined ? {} : { beforeSequence: through + 1 }),
    thread: conversationTaskID,
    kinds: [surroundingsCodec.kind],
    order: 'newest',
    limit: 1,
  });

  return latest === undefined
    ? { hasCompany: false, version: 0 }
    : surroundingsCodec.decode(latest.record.payload);
}
