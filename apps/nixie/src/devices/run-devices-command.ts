import type { HostAction, HostActionAnswer } from '@heynixie/contract/host';
import type { LongHostAnswer } from '@heynixie/local-server';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { runActionCommand } from '../host/run-action-command.ts';
import type { HOST_ACTIONS } from '../start/constants.ts';
import type { DevicesArgs } from './parse-devices-args.ts';

export interface DevicesCommand {
  readonly parsed: DevicesArgs;
  readonly requestAction: (action: HostAction) => Promise<LongHostAnswer<HostActionAnswer>>;
  readonly socketPath: string;
  readonly print: (line: string) => void;
}

// Lists or changes the running nixie's browsers and passkeys, and prints the answer as one line of
// JSON, or why there is none. Returns the exit code.
export function runDevicesCommand(command: DevicesCommand): Promise<number> {
  const parsed = command.parsed;

  if (parsed.kind === 'usage') {
    command.print(parsed.line);

    return Promise.resolve(2);
  }

  return runActionCommand({
    socketPath: command.socketPath,
    print: command.print,
    requestAction: async () => {
      const requested = await command.requestAction(buildDevicesAction(parsed));

      if (requested.kind !== 'answered' || requested.answer.kind !== 'done') {
        return requested;
      }

      const value = toPrintedValue(parsed, requested.answer.value);

      return { kind: 'answered', answer: { kind: 'done', value } };
    },
  });
}

type DevicesAsk = Exclude<DevicesArgs, { readonly kind: 'usage' }>;

interface DevicesAction extends HostAction {
  readonly operation: (typeof HOST_ACTIONS)[number];
}

function buildDevicesAction(ask: DevicesAsk): DevicesAction {
  return match(ask)
    .returnType<DevicesAction>()
    .with({ kind: 'list-sessions' }, () => ({ operation: 'devices.list', input: {} }))
    .with({ kind: 'rename-session' }, (rename) => ({
      operation: 'devices.rename',
      input: { sessionID: rename.sessionID, deviceName: rename.deviceName },
    }))
    .with({ kind: 'list-passkeys' }, () => ({ operation: 'devices.list-passkeys', input: {} }))
    .with({ kind: 'revoke-passkey' }, (revoke) => ({
      operation: 'devices.revoke-passkey',
      input: { passkeyID: revoke.passkeyID },
    }))
    .exhaustive();
}

const listedSessions = z.array(z.object({ isThisOne: z.boolean() }).catchall(z.json()));
const endedPasskey = z.object({ endedAtMs: z.int() });

type DoneValue = Extract<HostActionAnswer, { readonly kind: 'done' }>['value'];

function toPrintedValue(ask: DevicesAsk, value: DoneValue): DoneValue {
  return (
    match(ask)
      .returnType<DoneValue>()

      // no browser asks here, so none is this one
      .with({ kind: 'list-sessions' }, () =>
        listedSessions.parse(value).map((listed) => {
          const { isThisOne: _, ...session } = listed;

          return session;
        }),
      )
      .with({ kind: 'rename-session' }, (rename) => ({
        sessionID: rename.sessionID,
        label: rename.deviceName,
      }))
      .with({ kind: 'list-passkeys' }, () => value)
      .with({ kind: 'revoke-passkey' }, (revoke) => ({
        passkeyID: revoke.passkeyID,
        endedAtMs: endedPasskey.parse(value).endedAtMs,
      }))
      .exhaustive()
  );
}
