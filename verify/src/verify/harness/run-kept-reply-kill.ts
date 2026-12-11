import type { FaultPointArm, FaultPointArrival, ScriptedModel } from '@heynixie/testing';
import type { z } from 'zod';
import type { controlRoutes } from './control-routes';

interface KilledServer {
  readonly request: (operation: 'arm', args: FaultPointArm) => Promise<unknown>;
  readonly waitForArrival: (point: string, workID?: string) => Promise<FaultPointArrival>;
  readonly kill: () => Promise<unknown>;
}

export interface KeptReplyKillDependencies {
  readonly model: Pick<ScriptedModel, 'addReplies'>;

  // the nixie process that runs now, which the harness replaces after each exit
  readonly readServer: () => KilledServer;

  // whether the harness runs the conversation on the loop harness, which the fault point needs
  readonly isLoopOn: boolean;
}

const point = 'loop.message.stored';

// Queues an answer with text and a clock read, then the closing reply, and kills nixie once the
// conversation's step stores that answer. The harness starts nixie again, which ends the cut step as
// interrupted, and the next step runs the clock read and sends the closing request.
export async function runKeptReplyKill(
  dependencies: KeptReplyKillDependencies,
  reply: z.output<typeof controlRoutes.addKeptReplyKill.input>,
): Promise<number> {
  if (!dependencies.isLoopOn) {
    throw new Error('the harness runs no loop harness: start it with NIXIE_VERIFY_LOOP=1');
  }

  const server = dependencies.readServer();

  await server.request('arm', { point, kind: 'task', workID: 'conversation', times: 1 });

  const replies = [
    { text: reply.text, toolUse: { name: 'time.now', input: {} } },
    { text: reply.closing },
  ];

  dependencies.model.addReplies(...replies);
  void killAtArrival(server);

  return replies.length;
}

// The wait fails when nixie exits before the step stores the answer, and then nothing is left to
// kill, and the armed point goes with the process.
async function killAtArrival(server: KilledServer): Promise<void> {
  const arrival = await server.waitForArrival(point, 'conversation').catch(() => null);

  if (arrival !== null) {
    await server.kill();
  }
}
