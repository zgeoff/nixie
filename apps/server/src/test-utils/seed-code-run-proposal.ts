import type { APIContext } from '@heynixie/api';
import { writeRecords } from '@heynixie/log/records';
import { buildActionProposalInput } from '@heynixie/policy/action';
import { toolCalledCodec } from '@heynixie/tools/records';
import invariant from 'tiny-invariant';

// The code.run call that names a skill and 2 input files, and the proposal that asks the owner
// about it. The program text and the file IDs are what the call stored.
export async function seedCodeRunProposal(
  context: APIContext,
  toolName = 'code.run',
): Promise<{ readonly shortID: string }> {
  const input = {
    language: 'python',
    program: 'print(open("orders.csv").read())',
    files: [
      { path: 'orders.csv', note: 'k3p9m2x7qa' },
      { path: 'data/logo.png', image: 'm4x8q2k7pa' },
    ],
    skills: ['charts'],
  };

  const [called] = await writeRecords(context.log, [
    {
      kind: 'tool_called',
      definitions: context.definitions(),
      thread: 'conversation',
      payload: toolCalledCodec.encode({
        callID: 'call-1',
        runID: 'run-1',
        toolUseID: null,
        tool: toolName,
      }),
      erasable: { input },
    },
  ]);

  invariant(called, 'the log wrote the call');

  const proposed = buildActionProposalInput({
    definitions: context.definitions(),
    thread: 'conversation',
    callSequence: called.sequence,
    tool: toolName,
    effects: ['code_run'],
    cause: 'always_ask',
    input,
    destinations: [],
  });

  await writeRecords(context.log, [proposed.record]);

  return { shortID: proposed.shortID };
}
