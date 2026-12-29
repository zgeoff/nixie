import { startFakeATCGateway } from '@heynixie/coding-atc/test-utils';
import type { FakeATCGateway, FakeATCSession } from '@heynixie/coding-atc/test-utils';
import { P, match } from 'ts-pattern';
import type { z } from 'zod';
import type { controlRoutes } from './control-routes.ts';

type ServiceChange = z.output<typeof controlRoutes.updateCodingService.input>;

type SessionChange = z.output<typeof controlRoutes.updateCodingSession.input>;

type ListedSession = z.output<typeof controlRoutes.codingSessions.output>['sessions'][number];

export interface CodingAPI {
  readonly url: string;

  // How the service treats nixie from now on.
  readonly update: (change: ServiceChange) => void;

  // Puts a session there, or says what the newest one with this name does next. It throws for a name
  // that the service doesn't have.
  readonly updateSession: (change: SessionChange) => void;
  readonly list: () => readonly ListedSession[];

  // Forgets every session, and takes the key again.
  readonly reset: () => void;
  readonly stop: () => Promise<void>;
}

// A stand-in for the coding service that the user connects: a gateway that speaks as a real one does.
// No agent works in its sessions, so each one does what a check says.
export function startCodingAPI(readNowMs: () => number): CodingAPI {
  const gateway = startFakeATCGateway({ now: readNowMs, daemons: ['studio', 'cloud'] });

  return {
    url: gateway.url,
    update: (change) => {
      if (change.key !== undefined) {
        gateway.setTokenTaken(change.key === 'taken');
      }

      if (change.holdStart === true) {
        gateway.failNext('session.spawn', { kind: 'held' });
      }
    },
    updateSession: (change) => {
      writeSessionChange(gateway, change, readNowMs());
    },
    list: () =>
      [...gateway.sessions.values()].map((session) => ({
        name: session.name,
        state: toShownState(session),
        machine: `${session.daemon}/${session.targetID}`,
        prompt: session.prompt ?? '',
        received: collectReceived(gateway, session.id),
      })),
    reset: gateway.reset,
    stop: gateway.stop,
  };
}

function writeSessionChange(gateway: FakeATCGateway, change: SessionChange, nowMs: number): void {
  if (change.add === true) {
    gateway.addSession({
      id: `studio.3f9a1c2e.added-${String(gateway.sessions.size + 1)}`,
      name: change.name,
      cwd: '/work/shed',
      prompt: 'Paint the shed green.',
      daemon: 'studio',
      targetID: 'default',
      ...(change.permissionMenu === true
        ? {
            state: 'blocked',
            menu: {
              text: 'May I edit the garden layout?',
              options: [
                { option: 1, label: 'Allow once', checked: null, highlighted: true },
                { option: 2, label: 'Decline', checked: null, highlighted: false },
              ],
              menuToken: 'garden-layout-menu',
            },
          }
        : {}),
    });
  }

  const session = [...gateway.sessions.values()].findLast((one) => one.name === change.name);

  if (session === undefined) {
    throw new Error(`the coding service has no session named ${change.name}`);
  }

  const facts = { session: session.id, at: nowMs };

  if (change.note !== undefined) {
    const note = change.note;

    gateway.emit({ ...facts, kind: 'note', detail: note.text, label: note.label, text: note.text });
  }

  if (change.answer !== undefined) {
    const message = gateway.findNewestMessage(session.id);

    if (message === null) {
      throw new Error(`no message reached ${change.name}, so it has nothing to answer`);
    }

    gateway.emit({
      ...facts,
      kind: 'message-answered',
      detail: change.answer,
      message,
      text: change.answer,
    });
  }

  if (change.state !== undefined) {
    const state = toGatewayState(change.state);

    session.state = state.state;
    session.harness = state.harness;
    session.pending = change.question ?? null;
    session.result = change.reply ?? session.result;

    gateway.emit({ ...facts, kind: 'state-changed', detail: null });
  }
}

type GatewayState = Pick<FakeATCSession, 'state' | 'harness'>;

function toGatewayState(state: NonNullable<SessionChange['state']>): GatewayState {
  return match(state)
    .returnType<GatewayState>()
    .with('running', () => ({ state: 'working', harness: 'running' }))
    .with('waiting', () => ({ state: 'blocked', harness: 'running' }))
    .with('idle', () => ({ state: 'idle', harness: 'running' }))
    .with('ended', () => ({ state: 'exited', harness: 'exited' }))
    .with('gone', () => ({ state: 'exited', harness: 'suspended' }))
    .exhaustive();
}

function toShownState(session: GatewayState): string {
  return match(session)
    .with({ state: 'working' }, () => 'running')
    .with({ state: 'blocked' }, () => 'waiting')
    .with({ state: 'exited', harness: 'suspended' }, () => 'gone')
    .with({ state: 'exited' }, () => 'ended')
    .with({ state: P.union('idle', 'done', 'error') }, () => 'idle')
    .exhaustive();
}

// Each text once, though nixie may send a message again under its key.
function collectReceived(gateway: FakeATCGateway, sessionID: string): ListedSession['received'] {
  const keys = new Set<unknown>();

  return gateway.calls.flatMap((call) => {
    if (call.args['session'] !== sessionID) {
      return [];
    }

    if (call.procedure === 'session.choose') {
      const press = call.args['label'] ?? call.args['key'];

      return typeof press === 'string' ? [{ kind: 'choose', text: press }] : [];
    }

    const text = call.args['text'];
    const key = call.args['idempotencyKey'];
    const kind = call.procedure === 'session.submit' ? 'steer' : 'message';
    const isText = call.procedure === 'session.submit' || call.procedure === 'session.message';

    if (!isText || typeof text !== 'string' || keys.has(key)) {
      return [];
    }

    if (key !== undefined) {
      keys.add(key);
    }

    return [{ kind, text }];
  });
}
