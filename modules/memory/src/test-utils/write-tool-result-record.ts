import type { Log } from '@heynixie/log/records';
import { writeRecords } from '@heynixie/log/records';
import invariant from 'tiny-invariant';

export interface ToolResultRecord {
  readonly thread: string;
  readonly tool: string;

  // the text of the result
  readonly page: string;
}

// Writes a tool call and its result, and returns the sequence of the result.
export async function writeToolResultRecord(log: Log, result: ToolResultRecord): Promise<number> {
  const [call] = await writeRecords(log, [
    {
      kind: 'tool_called',
      definitions: { snapshotHash: 'sha256:test' },
      thread: result.thread,
      payload: { callID: 'call-test', runID: 'run-test', toolUseID: null, tool: result.tool },
      erasable: { input: {} },
    },
  ]);

  invariant(call, 'the log wrote no tool_called record');

  const [written] = await writeRecords(log, [
    {
      kind: 'tool_result',
      definitions: { snapshotHash: 'sha256:test' },
      thread: result.thread,
      parent: call.sequence,
      contentSource: 'untrusted',
      payload: { outcome: 'result', sources: { result: 'untrusted' } },
      erasable: { result: { page: result.page } },
    },
  ]);

  invariant(written, 'the log wrote no tool_result record');

  return written.sequence;
}
