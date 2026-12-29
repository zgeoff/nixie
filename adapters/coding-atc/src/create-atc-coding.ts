import { connectATC } from './call/connect-atc.ts';
import type { ATCFleet } from './call/connect-atc.ts';
import { runATCCall } from './call/run-atc-call.ts';
import { readSessionEvents } from './events/read-session-events.ts';
import { mapATCState, toListedState } from './session/map-atc-state.ts';
import { parseTarget } from './session/parse-target.ts';
import { pickDaemonNotUp } from './session/pick-daemon-not-up.ts';
import { readTranscriptTurns } from './session/read-transcript-turns.ts';
import type {
  GatewayMenu,
  Reply,
  ServiceLine,
  SessionEntry,
  SessionEvent,
  SessionState,
  SessionTurn,
} from './types.ts';

export interface ATCCodingOptions {
  readonly clock: { readonly now: () => number };
}

interface StartedSession {
  readonly sessionID: string;
  readonly state: SessionState;
}

interface Brief {
  readonly name: string;
  readonly prompt: string;
  readonly repo: { readonly url: string; readonly ref: string };

  // The daemon and its target, such as studio/default.
  readonly target: string;
  readonly agent: string | null;
  readonly model: string | null;
}

interface FoundSession extends StartedSession {
  readonly target: string;
  readonly name: string;
  readonly folder: string;
}

interface ReadOptions {
  readonly prompt: boolean;
  readonly turns: number;
}

interface SessionRead {
  readonly target: string;
  readonly name: string;
  readonly state: SessionState;
  readonly question: string | null;
  readonly lastReply: string | null;
  readonly prompt: string | null;
  readonly turns: readonly SessionTurn[] | null;
}

interface TrailOptions {
  readonly cursor: string;
  readonly waitMs: number;
}

interface TrailPage {
  readonly cursor: string;
  readonly events: readonly SessionEvent[];
}

interface SessionMenu {
  readonly text: string;
  readonly options: readonly {
    readonly number: number;
    readonly label: string;
    readonly isTicked: boolean | null;
    readonly isPicked: boolean;
  }[];
  readonly token: string;
}

type MenuChoice = { readonly token: string } & (
  | { readonly option: number; readonly label: string }
  | { readonly isDismissed: true }
);

interface ATCCoding {
  readonly readCursor: (line: ServiceLine) => Promise<Reply<string>>;
  readonly start: (line: ServiceLine, brief: Brief, key: string) => Promise<Reply<StartedSession>>;
  readonly read: (
    line: ServiceLine,
    sessionID: string,
    options: ReadOptions,
  ) => Promise<Reply<SessionRead>>;
  readonly list: (
    line: ServiceLine,
    targets: readonly string[],
  ) => Promise<Reply<readonly FoundSession[]>>;
  readonly steer: (line: ServiceLine, sessionID: string, text: string) => Promise<Reply<null>>;
  readonly readMenu: (line: ServiceLine, sessionID: string) => Promise<Reply<SessionMenu | null>>;
  readonly choose: (
    line: ServiceLine,
    sessionID: string,
    choice: MenuChoice,
  ) => Promise<Reply<{ readonly menu: SessionMenu | null; readonly pressed: string }>>;
  readonly message: (
    line: ServiceLine,
    sessionID: string,
    text: string,
    key: string,
  ) => Promise<Reply<{ readonly messageRef: string }>>;
  readonly stop: (line: ServiceLine, sessionID: string) => Promise<Reply<null>>;
  readonly readEvents: (line: ServiceLine, options: TrailOptions) => Promise<Reply<TrailPage>>;
}

// atc refuses a message as unsupported while the agent still loads, in the session's first minute.
const EARLY_MS = 60_000;

// The way to coding sessions through an atc gateway, with its own typed client.
export function createATCCoding(options: ATCCodingOptions): ATCCoding {
  return {
    readCursor,
    start: startSession,
    read: readSession,
    list: listSessions,
    steer: async (line, sessionID, text) => {
      const typed = await runATCCall(
        () => connectATC(line).session.submit({ session: sessionID, text }),
        { procedure: 'session.submit', isKeyed: false },
      );

      return typed.kind === 'ok' ? { kind: 'ok', value: null } : typed;
    },
    readMenu: readSessionMenu,
    choose: chooseSessionMenu,
    message: async (line, sessionID, text, key) => {
      const atc = connectATC(line);

      const sent = await runATCCall(
        () => atc.session.message({ session: sessionID, text, idempotencyKey: key }),
        { procedure: 'session.message', isKeyed: true },
      );

      if (sent.kind === 'ok') {
        return { kind: 'ok', value: { messageRef: sent.value.message } };
      }

      if (sent.kind === 'refused' && sent.reason === 'unsupported') {
        const createdAtMs = await readCreatedAtMs(atc, sessionID);

        const isEarly = createdAtMs !== null && options.clock.now() - createdAtMs < EARLY_MS;

        return isEarly ? { ...sent, canClear: true } : sent;
      }

      return sent;
    },
    stop: async (line, sessionID) => {
      const stopped = await runATCCall(
        () => connectATC(line).session.kill({ session: sessionID }),
        { procedure: 'session.kill', isKeyed: false },
      );

      return stopped.kind === 'ok' ? { kind: 'ok', value: null } : stopped;
    },
    readEvents,
  };
}

const READ_EVENTS = { procedure: 'events.read', isKeyed: false } as const;
const PAGE_EVENTS = 200;

// The first page holds the newest events of each daemon. What doesn't fit on it still lies ahead of its
// cursor, so the newest place is the end of the last page.
async function readCursor(line: ServiceLine): Promise<Reply<string>> {
  const atc = connectATC(line);
  let from: { readonly cursor?: string } = {};

  for (;;) {
    const place = from;

    const page = await runATCCall(
      () => atc.events.read({ ...place, limit: PAGE_EVENTS }),
      READ_EVENTS,
    );

    if (page.kind !== 'ok') {
      return page;
    }

    if (!page.value.more) {
      return { kind: 'ok', value: page.value.cursor };
    }

    from = { cursor: page.value.cursor };
  }
}

const UNREADABLE_TARGET = {
  kind: 'refused',
  canClear: false,
  reason: 'write its machine as daemon/target, such as studio/default',
} as const;

async function startSession(
  line: ServiceLine,
  brief: Brief,
  key: string,
): Promise<Reply<StartedSession>> {
  const target = parseTarget(brief.target);

  if (target === null) {
    return UNREADABLE_TARGET;
  }

  const spawned = await runATCCall(
    () =>
      connectATC(line).session.spawn({
        name: brief.name,
        prompt: brief.prompt,
        ...(brief.agent === null ? {} : { agent: brief.agent }),
        ...(brief.model === null ? {} : { model: brief.model }),
        daemon: target.daemon,
        target: target.targetID,
        workspace: { kind: 'git', url: brief.repo.url, ref: brief.repo.ref },

        // The rules allowed the repository with the start.
        trustClonedWorkspace: true,
        idempotencyKey: key,
      }),
    { procedure: 'session.spawn', isKeyed: true },
  );

  if (spawned.kind !== 'ok') {
    return spawned;
  }

  const entry = spawned.value.session;

  return { kind: 'ok', value: { sessionID: entry.id, state: toListedState(entry) } };
}

const READ_SESSION = { procedure: 'session.get', isKeyed: false } as const;

async function readSession(
  line: ServiceLine,
  sessionID: string,
  options: ReadOptions,
): Promise<Reply<SessionRead>> {
  const atc = connectATC(line);

  const read = await runATCCall(() => atc.session.get({ session: sessionID }), READ_SESSION);

  if (read.kind !== 'ok') {
    return read;
  }

  const entry = read.value.session;
  const state = mapATCState(entry.state, entry.lifecycle.harness);

  // Taken for any other state, it would tell of a change that nobody saw.
  if (state === null) {
    return {
      kind: 'refused',
      canClear: false,
      reason: 'its state is one that nixie does not know',
    };
  }

  const turns = await readTranscriptTurns(atc, sessionID, options.turns);

  if (turns.kind !== 'ok') {
    return turns;
  }

  return {
    kind: 'ok',
    value: {
      target: toTargetText(entry),
      name: entry.name,
      state,
      question: state === 'waiting' ? (read.value.pending?.message ?? null) : null,
      lastReply: read.value.result ?? null,
      prompt: options.prompt ? (read.value.prompt ?? null) : null,
      turns: turns.value,
    },
  };
}

function toTargetText(entry: SessionEntry): string {
  return `${entry.locator.daemon}/${entry.locator.targetID}`;
}

async function listSessions(
  line: ServiceLine,
  targets: readonly string[],
): Promise<Reply<readonly FoundSession[]>> {
  const listed = await runATCCall(() => connectATC(line).session.list({}), {
    procedure: 'session.list',
    isKeyed: false,
  });

  if (listed.kind !== 'ok') {
    return listed;
  }

  const sessions = listed.value.sessions
    .filter((entry) => targets.includes(toTargetText(entry)))
    .map((entry) => ({
      sessionID: entry.id,
      target: toTargetText(entry),
      name: entry.name,
      folder: entry.cwd,
      state: toListedState(entry),
    }));

  const machines = targets.map((target) => parseTarget(target)).filter((target) => target !== null);

  if (machines.length === 0) {
    return UNREADABLE_TARGET;
  }

  const notUp = pickDaemonNotUp(listed.value.daemons, machines);

  // A list that is empty because a machine doesn't answer is a refusal, and never an empty list.
  return sessions.length === 0 && notUp !== null ? notUp : { kind: 'ok', value: sessions };
}

async function readSessionMenu(
  line: ServiceLine,
  sessionID: string,
): Promise<Reply<SessionMenu | null>> {
  const read = await runATCCall(() => connectATC(line).session.menu({ session: sessionID }), {
    procedure: 'session.menu',
    isKeyed: false,
  });

  return read.kind === 'ok' ? { kind: 'ok', value: mapSessionMenu(read.value.menu) } : read;
}

function mapSessionMenu(menu: GatewayMenu | null): SessionMenu | null {
  return menu === null
    ? null
    : {
        text: menu.text,
        token: menu.menuToken,
        options: menu.options.map((option) => ({
          number: option.option,
          label: option.label,
          isTicked: option.checked,
          isPicked: option.highlighted,
        })),
      };
}

async function chooseSessionMenu(line: ServiceLine, sessionID: string, choice: MenuChoice) {
  const selection =
    'isDismissed' in choice
      ? { key: 'escape' as const }
      : { option: choice.option, label: choice.label };

  const chosen = await runATCCall(
    () =>
      connectATC(line).session.choose({
        session: sessionID,
        menuToken: choice.token,
        ...selection,
      }),
    { procedure: 'session.choose', isKeyed: false },
  );

  return chosen.kind === 'ok'
    ? {
        kind: 'ok' as const,
        value: { pressed: chosen.value.pressed, menu: mapSessionMenu(chosen.value.menu) },
      }
    : chosen;
}

async function readCreatedAtMs(atc: ATCFleet, sessionID: string): Promise<number | null> {
  const read = await runATCCall(() => atc.session.get({ session: sessionID }), READ_SESSION);

  return read.kind === 'ok' ? read.value.session.createdAt : null;
}

async function readEvents(line: ServiceLine, options: TrailOptions): Promise<Reply<TrailPage>> {
  const atc = connectATC(line);
  let cursor = options.cursor;

  for (;;) {
    const from = { cursor, limit: PAGE_EVENTS, waitMs: options.waitMs };

    const page = await runATCCall(() => atc.events.read(from), READ_EVENTS);

    if (page.kind !== 'ok') {
      return page;
    }

    const events = await readSessionEvents(atc, page.value.events, line.signal);

    if (events.kind !== 'ok') {
      return events;
    }

    cursor = page.value.cursor;

    if (events.value.length > 0 || !page.value.more) {
      return { kind: 'ok', value: { cursor, events: events.value } };
    }
  }
}
