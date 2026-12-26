import type { ExecStream } from '@heynixie/sandbox';
import type { SandboxGuest, ScriptProcess } from '@heynixie/script-replay';
import type { Clock } from '@zgeoff/std';
import { readUsedFunctions } from '../check/read-used-functions.ts';
import { OPENING_VARIABLE, SCRIPT_GUEST_PATH, SCRIPT_LIMITS } from '../constants.ts';
import { answerScriptGuest } from './answer-script-guest.ts';
import { createJobBoard } from './create-job-board.ts';

export interface ScriptProcessPlan {
  // The name of a pinned image with Bun on its PATH.
  readonly image: string;

  // The bundled program of this package.
  readonly guestScript: Uint8Array<ArrayBuffer>;
  readonly clock: Clock;
}

interface Program {
  readonly sandboxID: string;
  isGone: boolean;
}

// The host's half: a list of replays, which the program in the sandbox works through.
export function createScriptProcess(plan: ScriptProcessPlan): ScriptProcess {
  const board = createJobBoard(plan.clock);

  const held: { program: Program | null; starting: Promise<void> } = {
    program: null,
    starting: Promise.resolve(),
  };

  const startProgram = async (guest: SandboxGuest): Promise<void> => {
    const sandboxID = guest.sandboxID;

    if (held.program?.sandboxID === sandboxID && !held.program.isGone) {
      return;
    }

    const opening = crypto.randomUUID();

    await guest.copyIn([{ path: SCRIPT_GUEST_PATH, content: plan.guestScript }]);

    const stream = await guest.spawn({
      // Neither file of the folder it starts in reaches it.
      argv: ['bun', '--no-env-file', '--config=/dev/null', SCRIPT_GUEST_PATH],
      env: { [OPENING_VARIABLE]: opening },
      maxMessageBytes: 1,
    });

    const program = { sandboxID, isGone: false };

    held.program = program;

    board.open(opening);
    void noteExit(stream, program);
  };

  return {
    image: plan.image,
    limits: SCRIPT_LIMITS,
    readFunctions: readUsedFunctions,
    start: (guest) => {
      const before = held.starting;

      const start = async (): Promise<void> => {
        await Promise.allSettled([before]);

        await startProgram(guest);
      };

      held.starting = start();

      return held.starting;
    },
    replay: (script, heard, signal) => board.run({ script, heard }, signal),
    answer: (request) => answerScriptGuest(board, plan.clock, request),
  };
}

async function noteExit(stream: ExecStream, program: Program): Promise<void> {
  await Promise.allSettled([stream.exit]);

  program.isGone = true;
}
