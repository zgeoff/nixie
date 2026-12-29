import invariant from 'tiny-invariant';
import type {
  CodingService,
  MenuAnswer,
  MenuChoice,
  NoteLabel,
  ServiceLine,
  ServiceReply,
  SessionMenu,
  SessionRead,
  SessionState,
  SessionTurn,
  TrailEvent,
} from '../types.ts';

type CallName = keyof CodingService;

type Failure = Exclude<ServiceReply<never>, { kind: 'ok' }>;

interface StandInSession {
  readonly sessionID: string;
  readonly target: string;
  readonly name: string;
  readonly folder: string;
  readonly state: SessionState;
  readonly question: string | null;
  readonly lastReply: string | null;
  readonly prompt: string;
  readonly turns: readonly SessionTurn[] | null;
  readonly menu: SessionMenu | null;
}

// One call as it reached the service.
interface StandInCall {
  readonly call: CallName;
  readonly sessionID?: string;
  readonly text?: string;
  readonly key?: string;
  readonly choice?: MenuChoice;
}

type Said =
  | { readonly kind: 'note'; readonly label: NoteLabel; readonly text: string }
  | {
      readonly kind: 'answered' | 'unanswered';
      readonly messageRef: string;
      readonly text: string;
    };

// What the stand-in reads of a line.
type StandInLine = Pick<ServiceLine, 'principal' | 'signal'>;

type StandInCalls = {
  readonly [Name in CallName]: CodingService[Name] extends (
    line: ServiceLine,
    ...rest: infer Rest
  ) => infer Reply
    ? (line: StandInLine, ...rest: Rest) => Reply
    : never;
};

interface HeldReply {
  // Settles once the call has come and the service has done what it asks.
  readonly reached: Promise<void>;
  readonly release: () => void;
}

export interface StandInService {
  readonly service: StandInCalls;

  // Every call but the reads of the trail, in order.
  readonly calls: readonly StandInCall[];

  // The name nixie signed in with on its newest call.
  readonly getPrincipal: () => string | null;
  readonly listSessions: () => readonly StandInSession[];

  // Puts a session there that nixie didn't start.
  readonly addSession: (
    session: Partial<StandInSession> & Pick<StandInSession, 'sessionID'>,
  ) => void;

  // Changes a session, and says so in the trail.
  readonly changeSession: (sessionID: string, changes: Partial<StandInSession>) => void;
  readonly removeSession: (sessionID: string) => void;

  // Puts what a session says in the trail.
  readonly say: (sessionID: string, said: Said) => void;

  // Answers the newest message that reached the session.
  readonly answerMessage: (sessionID: string, text: string) => void;

  // Answers each such call this way, with nothing done, until it is set to null.
  readonly setFailure: (call: CallName, failure: Failure | null) => void;

  // Leaves each read of the session with no answer, as when its machine is off.
  readonly silenceSession: (sessionID: string) => void;

  // Does what the next such call asks, and holds the answer to it.
  readonly holdNextReply: (call: CallName) => HeldReply;

  // Does what the next such call asks, and loses the answer to it.
  readonly loseNextReply: (call: CallName) => void;
}

const NO_ANSWER = { kind: 'unknown', reason: 'no answer came' } as const;

// A coding service with nothing behind it, whose sessions do only what the test says.
export function createStandInService(
  options: { readonly now?: () => number } = {},
): StandInService {
  const now = options.now ?? (() => 0);

  const sessions = new Map<string, StandInSession>();
  const started = new Map<string, string>();
  const sent = new Map<string, string>();
  const asked = new Map<string, string>();
  const failures = new Map<CallName, Failure>();
  const lost = new Set<CallName>();
  const silent = new Set<string>();

  const held = new Map<
    CallName,
    { readonly reach: () => void; readonly released: Promise<void> }
  >();

  const calls: StandInCall[] = [];
  const trail: TrailEvent[] = [];
  const signedIn: { principal: string | null } = { principal: null };

  const answer = async <Value>(
    line: StandInLine,
    called: StandInCall,
    work: () => ServiceReply<Value>,
  ): Promise<ServiceReply<Value>> => {
    line.signal.throwIfAborted();

    signedIn.principal = line.principal;

    if (called.call !== 'readEvents' && called.call !== 'readCursor') {
      calls.push(called);
    }

    const isSilent = called.call === 'read' && silent.has(called.sessionID ?? '');
    const failure = isSilent ? NO_ANSWER : failures.get(called.call);
    const reply = failure ?? work();
    const hold = held.get(called.call);

    held.delete(called.call);
    hold?.reach();

    await hold?.released;

    return lost.delete(called.call) ? NO_ANSWER : reply;
  };

  const withSession = <Value>(
    sessionID: string,
    work: (session: StandInSession) => Value,
  ): ServiceReply<Value> => {
    const session = sessions.get(sessionID);

    return session === undefined ? { kind: 'missing' } : { kind: 'ok', value: work(session) };
  };

  const addEvent = (sessionID: string, said: Said | { readonly kind: 'touched' }): void => {
    trail.push({ key: `event-${String(trail.length + 1)}`, sessionID, atMs: now(), ...said });
  };

  const addSession: StandInService['addSession'] = (session) => {
    sessions.set(session.sessionID, {
      target: 'studio/default',
      name: 'Paint the shed',
      folder: '/work/shed',
      state: 'running',
      question: null,
      lastReply: null,
      prompt: 'Paint the shed green.',
      turns: [],
      menu: null,
      ...session,
    });
  };

  const changeSession: StandInService['changeSession'] = (sessionID, changes) => {
    const session = sessions.get(sessionID);

    invariant(session !== undefined, 'the test changes a session that is there');

    sessions.set(sessionID, { ...session, ...changes });

    addEvent(sessionID, { kind: 'touched' });
  };

  const service: StandInCalls = {
    readCursor: (line) =>
      answer(line, { call: 'readCursor' }, () => ({ kind: 'ok', value: String(trail.length) })),
    start: (line, brief, key) =>
      answer(line, { call: 'start', text: brief.prompt, key }, () => {
        const sessionID = started.get(key) ?? `session-${String(sessions.size + 1)}`;

        if (!started.has(key)) {
          started.set(key, sessionID);

          addSession({ sessionID, target: brief.target, name: brief.name, prompt: brief.prompt });
          addEvent(sessionID, { kind: 'touched' });
        }

        return withSession(sessionID, (session) => ({ sessionID, state: session.state }));
      }),
    read: (line, sessionID, wanted) =>
      answer(line, { call: 'read', sessionID }, () =>
        withSession(sessionID, (session): SessionRead => ({
          target: session.target,
          name: session.name,
          state: session.state,
          question: session.question,
          lastReply: session.lastReply,
          prompt: wanted.prompt ? session.prompt : null,
          turns:
            wanted.turns === 0 || session.turns === null
              ? session.turns && []
              : session.turns.slice(-wanted.turns),
        })),
      ),
    list: (line, targets) =>
      answer(line, { call: 'list' }, () => ({
        kind: 'ok',
        value: [...sessions.values()].filter((session) => targets.includes(session.target)),
      })),
    steer: (line, sessionID, text) =>
      answer(line, { call: 'steer', sessionID, text }, () => {
        if (sessions.get(sessionID)?.menu) {
          return {
            kind: 'refused',
            canClear: false,
            reason: 'The session shows a permission prompt. Read it and pick with coding_choose',
          };
        }

        return withSession(sessionID, () => null);
      }),
    readMenu: (line, sessionID) =>
      answer(line, { call: 'readMenu', sessionID }, () =>
        withSession(sessionID, (session) => session.menu),
      ),
    choose: (line, sessionID, choice) =>
      answer<MenuAnswer>(line, { call: 'choose', sessionID, choice }, () => {
        const session = sessions.get(sessionID);

        if (session === undefined) {
          return { kind: 'missing' };
        }

        const pressed = pickMenuPress(session.menu, choice);

        if (pressed === null) {
          return {
            kind: 'refused',
            canClear: false,
            reason: 'Read the menu again with coding_choose before picking',
          };
        }

        changeSession(sessionID, { menu: null, state: 'running' });

        return { kind: 'ok', value: { menu: null, pressed } };
      }),
    message: (line, sessionID, text, key) =>
      answer(line, { call: 'message', sessionID, text, key }, () =>
        withSession(sessionID, () => {
          const messageRef = sent.get(key) ?? `message-${String(sent.size + 1)}`;

          sent.set(key, messageRef);
          asked.set(sessionID, messageRef);

          return { messageRef };
        }),
      ),
    stop: (line, sessionID) =>
      answer(line, { call: 'stop', sessionID }, () => {
        const reply = withSession(sessionID, () => null);

        if (reply.kind === 'ok') {
          changeSession(sessionID, { state: 'ended' });
        }

        return reply;
      }),
    readEvents: (line, from) =>
      answer(line, { call: 'readEvents' }, () => ({
        kind: 'ok',
        value: { cursor: String(trail.length), events: trail.slice(Number(from.cursor)) },
      })),
  };

  return {
    service,
    calls,
    getPrincipal: () => signedIn.principal,
    listSessions: () => [...sessions.values()],
    addSession,
    changeSession,
    removeSession: (sessionID) => {
      sessions.delete(sessionID);

      addEvent(sessionID, { kind: 'touched' });
    },
    say: addEvent,
    answerMessage: (sessionID, text) => {
      const messageRef = asked.get(sessionID);

      invariant(messageRef !== undefined, 'a message reached the session before its answer');
      addEvent(sessionID, { kind: 'answered', messageRef, text });
    },
    setFailure: (call, failure) => {
      if (failure === null) {
        failures.delete(call);
      } else {
        failures.set(call, failure);
      }
    },
    silenceSession: (sessionID) => {
      silent.add(sessionID);
    },
    holdNextReply: (call) => {
      const reached = Promise.withResolvers<void>();
      const released = Promise.withResolvers<void>();

      held.set(call, { reach: reached.resolve, released: released.promise });

      return { reached: reached.promise, release: released.resolve };
    },
    loseNextReply: (call) => {
      lost.add(call);
    },
  };
}

function pickMenuPress(menu: SessionMenu | null, choice: MenuChoice): string | null {
  if (menu === null || menu.token !== choice.token) {
    return null;
  }

  if ('isDismissed' in choice) {
    return 'escape';
  }

  return menu.options.some(
    (option) => option.number === choice.option && option.label === choice.label,
  )
    ? String(choice.option)
    : null;
}
