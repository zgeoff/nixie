import type {
  GuestToolRun,
  GuestTurnPlace,
  ToolEndpoint,
  ToolSession,
  ToolUseNote,
} from '@heynixie/tools/definition';
import type { ApprovedCallRequest, ApprovedRun } from '@heynixie/tools/run';

interface StubStepToken {
  readonly stepRunID: string;
  readonly session: ToolSession | null;
  readonly token: string;
  isStopped: boolean;
}

// one guest turn that a token opened, with what its guest reported
interface StubGuestTurn {
  readonly token: string;
  readonly toolUses: ToolUseNote[];
  resets: number;
}

export interface StubToolEndpoint {
  readonly endpoint: Pick<ToolEndpoint, 'startRun'>;

  readonly runs: readonly GuestToolRun[];

  readonly steps: readonly StubStepToken[];

  // each guest turn opened under a step's token or a run's own token, in order
  readonly guestTurns: readonly StubGuestTurn[];

  // each approved call that a step ran, with the token of the step that ran it
  readonly approved: readonly { readonly token: string; readonly request: ApprovedCallRequest }[];
}

export interface StubToolEndpointOptions {
  // The first starts reject, as a tool socket that cannot bind would.
  readonly failedStarts?: number;

  // What a step's approved call runs as; a stub that sets none refuses the call.
  readonly runApproved?: (token: string, request: ApprovedCallRequest) => Promise<ApprovedRun>;
}

export function buildStubToolEndpoint(options: StubToolEndpointOptions = {}): StubToolEndpoint {
  const runs: GuestToolRun[] = [];
  const steps: StubStepToken[] = [];
  const guestTurns: StubGuestTurn[] = [];
  const approved: { token: string; request: ApprovedCallRequest }[] = [];

  const openGuestTurn = (token: string): GuestTurnPlace => {
    const turn: StubGuestTurn = { token, toolUses: [], resets: 0 };

    guestTurns.push(turn);

    return {
      noteToolUse: (use) => {
        turn.toolUses.push(use);
      },
      noteContextReset: () => {
        turn.resets += 1;
      },
    };
  };

  return {
    runs,
    steps,
    guestTurns,
    approved,
    endpoint: {
      startRun: (run) => {
        runs.push(run);

        if (runs.length <= (options.failedStarts ?? 0)) {
          return Promise.reject(new Error('the tool socket could not bind'));
        }

        return Promise.resolve({
          runID: run.runID,
          token: 'run-token',
          socketPath: '/run/nixie/tools.sock',
          target: { path: '/run/nixie/tools.sock' },
          startStep: (stepRunID, session) => {
            const step: StubStepToken = {
              stepRunID,
              session: session ?? null,
              token: `step-token-${steps.length + 1}`,
              isStopped: false,
            };

            steps.push(step);

            return {
              token: step.token,
              openGuestTurn: () => openGuestTurn(step.token),
              readCallPlace,
              stop: () => {
                step.isStopped = true;

                return Promise.resolve();
              },
            };
          },
          runApproved: (token, request) => {
            approved.push({ token, request });

            return options.runApproved === undefined
              ? Promise.reject(new Error('the stub endpoint runs no approved call'))
              : options.runApproved(token, request);
          },
          openGuestTurn: () => openGuestTurn('run-token'),
          readCallPlace,
          stop: () => Promise.resolve(),
        });
      },
    },
  };
}

function readCallPlace(): Promise<never> {
  return Promise.reject(new Error('the stub endpoint places no call'));
}
