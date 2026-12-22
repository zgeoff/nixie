import { listCallTranscripts } from '@heynixie/calls';
import { cropImage } from '@heynixie/connectors/image';
import type { Log } from '@heynixie/log/records';
import type { LogIndex } from '@heynixie/memory';
import { buildLogReadImageTool, buildLogReadTool } from '@heynixie/memory';
import type { ToolDefinition } from '@heynixie/tools/definition';

// The tools that read the log: log.read searches a thread through the index, and log.read_image
// opens an image of a message.
export function buildLogReaders(
  log: Pick<Log, 'deploymentKey' | 'writer'>,
  readTaskNames: () => Promise<ReadonlyMap<string, string>>,
  index: LogIndex,
  imageLongEdge: number,
): readonly ToolDefinition[] {
  return [
    buildLogReadTool(log, readTaskNames, index, {
      listCalls: (range) => listCallTranscripts(log, range),
    }),
    buildLogReadImageTool(log, (bytes, region) => cropImage(bytes, region, imageLongEdge)),
  ];
}
