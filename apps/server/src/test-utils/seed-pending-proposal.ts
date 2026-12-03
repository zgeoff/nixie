import { systemClock } from '@heynixie/clock';
import { withWriteTransaction } from '@heynixie/log/records';
import { writeActionProposal } from '@heynixie/policy/action';
import { startDataLog } from './start-data-log';
import type { BootFiles } from './write-boot-files';

// A proposal to send mail, waiting on the conversation thread for the owner's answer, as it stands
// when nixie last ran. No nixie may hold the data's writer lock.
export async function seedPendingProposal(
  nixie: Pick<BootFiles, 'dataDir' | 'deploymentKey'>,
): Promise<{ readonly proposalShortID: string }> {
  const testLog = await startDataLog({
    dataDir: nixie.dataDir,
    deploymentKey: nixie.deploymentKey,
    clock: systemClock,
  });

  try {
    const context = testLog.context;

    const proposalShortID = await withWriteTransaction(context.log.writer, (tx) =>
      writeActionProposal(
        tx,
        { log: context.log, clock: context.clock, definitions: context.definitions },
        {
          definitions: context.definitions(),
          thread: 'conversation',
          callSequence: 1,
          tool: 'mail.send',
          effects: ['send'],
          cause: 'no_rule',
          input: { to: 'harbour@example.org' },
          destinations: [{ value: 'harbour@example.org', replyTarget: false }],
        },
      ),
    );

    return { proposalShortID };
  } finally {
    await testLog.writer.stop();
  }
}
