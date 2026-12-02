import type { Log } from '@heynixie/log/records';
import type { LogIndex } from '@heynixie/memory';
import { buildLogReadImageTool, buildLogReadTool } from '@heynixie/memory';
import type { ToolDefinition } from '@heynixie/tools/definition';

// The tools that read the conversation's log: log.read searches it through the index, and
// log.read_image opens an image of a message.
export function buildLogReaders(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  readTaskNames: () => Promise<ReadonlyMap<string, string>>,
  index: LogIndex,
): readonly ToolDefinition[] {
  return [buildLogReadTool(log, readTaskNames, index), buildLogReadImageTool(log)];
}
