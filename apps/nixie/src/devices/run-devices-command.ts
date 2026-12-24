import type { DevicesRequests, LongHostAnswer } from '@heynixie/local-server';
import { match } from 'ts-pattern';
import type { DevicesArgs } from './parse-devices-args.ts';
import type { DevicesAnswer } from './to-devices-answer.ts';

export interface DevicesCommand {
  readonly parsed: DevicesArgs;
  readonly requests: DevicesRequests;
  readonly socketPath: string;
  readonly print: (line: string) => void;
}

// Lists or changes the running nixie's browsers and passkeys, and prints the answer as one line of
// JSON, or why there is none. Returns the exit code.
export function runDevicesCommand(command: DevicesCommand): Promise<number> {
  const requests = command.requests;

  const printAnswer = async <Value>(
    request: Promise<LongHostAnswer<DevicesAnswer<Value>>>,
    toPrinted: (value: Value) => unknown,
  ): Promise<number> => {
    const requested = await request;

    if (requested.kind === 'answered' && requested.answer.kind === 'done') {
      command.print(JSON.stringify(toPrinted(requested.answer.value)));

      return 0;
    }

    command.print(formatFailure(requested, command.socketPath));

    return 1;
  };

  return match(command.parsed)
    .with({ kind: 'usage' }, (usage) => {
      command.print(usage.line);

      return Promise.resolve(2);
    })
    .with({ kind: 'list-sessions' }, () =>
      printAnswer(requests.listSessions(), (sessions) => sessions),
    )
    .with({ kind: 'rename-session' }, (rename) =>
      printAnswer(
        requests.renameSession({ sessionID: rename.sessionID, deviceName: rename.deviceName }),
        () => ({ sessionID: rename.sessionID, label: rename.deviceName }),
      ),
    )
    .with({ kind: 'list-passkeys' }, () =>
      printAnswer(requests.listPasskeys(), (passkeys) => passkeys),
    )
    .with({ kind: 'revoke-passkey' }, (revoke) =>
      printAnswer(requests.revokePasskey({ passkeyID: revoke.passkeyID }), (value) => ({
        passkeyID: revoke.passkeyID,
        endedAtMs: value.endedAtMs,
      })),
    )
    .exhaustive();
}

function formatFailure<Value>(
  requested: LongHostAnswer<DevicesAnswer<Value>>,
  socketPath: string,
): string {
  return match(requested)
    .returnType<string>()
    .with({ kind: 'answered' }, (answered) =>
      answered.answer.kind === 'refused'
        ? `refused ${answered.answer.reason}: ${answered.answer.detail}`
        : 'refused asked: your rules ask first, so nixie asks you in the web app; approve it there',
    )
    .with(
      { kind: 'not-running' },
      () => `refused not-running: no nixie answers at ${socketPath}; run nixie start first`,
    )
    .with({ kind: 'failed' }, (failed) => `refused failed: nixie answered ${failed.detail}`)
    .with(
      { kind: 'cut-off' },
      (cut) => `refused cut-off: nixie stopped answering, and may have done it: ${cut.detail}`,
    )
    .with(
      { kind: 'unfinished' },
      () => 'refused unfinished: nixie took the ask, and has not answered it yet',
    )
    .exhaustive();
}
