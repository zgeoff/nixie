import { systemClock } from '@heynixie/clock';
import { seedJoinedSession, wireTestCoding } from '@heynixie/coding/test-utils';
import { withWriteTransaction } from '@heynixie/log/records';
import { writeActionProposal } from '@heynixie/policy/action';
import { buildTaskRunnerRegistry, conversationRunner, sandboxRunner } from '@heynixie/tasks/runner';
import { startDataLog } from './start-data-log';
import type { BootFiles } from './write-boot-files';

export interface CodingApprovalSeed {
  readonly taskID: string;
  readonly proposalShortID: string;
}

// A coding task that supervises a joined session and asks to send mail, as it stands when nixie
// last ran with coding on. No nixie may hold the data's writer lock.
export async function seedCodingApproval(
  nixie: Pick<BootFiles, 'dataDir' | 'deploymentKey'>,
): Promise<CodingApprovalSeed> {
  const testLog = await startDataLog({
    dataDir: nixie.dataDir,
    deploymentKey: nixie.deploymentKey,
    clock: systemClock,
  });

  try {
    const wired = wireTestCoding(testLog.context);

    const context = {
      ...testLog.context,
      runners: buildTaskRunnerRegistry({
        definitions: [conversationRunner, sandboxRunner, wired.definition],
        defaultRunner: sandboxRunner,
      }),
    };

    const taskID = await seedJoinedSession(wired, context, {
      id: 'cloud.3f9a1c2e.00000001',
      name: 'login fix',
      state: 'idle',
    });

    const proposalShortID = await withWriteTransaction(context.log.writer, (tx) =>
      writeActionProposal(
        tx,
        { log: context.log, clock: context.clock, definitions: context.definitions },
        {
          definitions: context.definitions(),
          thread: taskID,
          callSequence: 1,
          tool: 'mail.send',
          effects: ['send'],
          cause: 'no_rule',
          input: { to: 'harbour@example.org' },
          destinations: [{ value: 'harbour@example.org', replyTarget: false }],
        },
      ),
    );

    return { taskID, proposalShortID };
  } finally {
    await testLog.writer.stop();
  }
}
