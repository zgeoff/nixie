import { z } from 'zod';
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

// A stand-in for the coding service that the user connects, which speaks as the test build's way to
// one does. No agent works in its sessions: each one does what a check says.
export function startCodingAPI(readNowMs: () => number): CodingAPI {
  const current = { service: buildServiceState() };

  const answerCall = async (request: Request): Promise<Response> => {
    const service = current.service;

    if (!service.isKeyTaken || !request.headers.has('authorization')) {
      return new Response(null, { status: 401 });
    }

    const call = new URL(request.url).pathname.slice(1);

    const body: unknown = await request.json();

    const reply = readReply({ service, name: call, body, nowMs: readNowMs() });

    if (call === 'start' && service.isStartHeld) {
      service.isStartHeld = false;

      await waitForAbort(request.signal);
    }

    return reply === null ? new Response(null, { status: 404 }) : Response.json(reply);
  };

  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, idleTimeout: 0, fetch: answerCall });

  return {
    url: server.url.href,
    update: (change) => {
      const service = current.service;

      service.isKeyTaken = change.key === undefined ? service.isKeyTaken : change.key === 'taken';
      service.isStartHeld ||= change.holdStart === true;
    },
    updateSession: (change) => {
      writeSessionChange(current.service, change, readNowMs());
    },
    list: () =>
      [...current.service.sessions.values()].map((session) => ({
        name: session.name,
        state: session.state,
        machine: session.target,
        prompt: session.prompt,
        received: [...session.received],
      })),
    reset: () => {
      current.service = buildServiceState();
    },
    stop: () => server.stop(true),
  };
}

interface CodingSession {
  readonly sessionID: string;
  readonly name: string;
  readonly target: string;
  readonly prompt: string;
  state: NonNullable<SessionChange['state']>;
  question: string | null;
  lastReply: string | null;

  // the newest message that waits for an answer
  messageRef: string | null;
  readonly received: { readonly kind: string; readonly text: string }[];
}

interface ServiceState {
  isKeyTaken: boolean;
  isStartHeld: boolean;
  readonly sessions: Map<string, CodingSession>;

  // the session or the message that each key made, so a repeat makes no other
  readonly made: Map<string, string>;
  readonly trail: object[];
}

function buildServiceState(): ServiceState {
  return {
    isKeyTaken: true,
    isStartHeld: false,
    sessions: new Map(),
    made: new Map(),
    trail: [],
  };
}

interface AskedCall {
  readonly service: ServiceState;
  readonly name: string;
  readonly body: unknown;
  readonly nowMs: number;
}

const MISSING = { kind: 'missing' };
const eventsSchema = z.object({ cursor: z.string() });
const listSchema = z.object({ targets: z.array(z.string()) });

const startSchema = z.object({
  key: z.string(),
  brief: z.object({ name: z.string(), prompt: z.string(), target: z.string() }),
});

const sessionSchema = z.object({ sessionID: z.string() });

// What the service answers a call, or null for a call that it doesn't have.
function readReply(asked: AskedCall): object | null {
  const service = asked.service;
  const call = asked.name;
  const body = asked.body;

  if (call === 'readCursor') {
    return buildReply(String(service.trail.length));
  }

  if (call === 'readEvents') {
    const from = Number(eventsSchema.parse(body).cursor);

    return buildReply({ cursor: String(service.trail.length), events: service.trail.slice(from) });
  }

  if (call === 'list') {
    const targets = listSchema.parse(body).targets;

    return buildReply(
      [...service.sessions.values()]
        .filter((session) => targets.includes(session.target))
        .map((session) => ({
          sessionID: session.sessionID,
          target: session.target,
          name: session.name,
          folder: '/work/shed',
          state: session.state,
        })),
    );
  }

  if (call === 'start') {
    return buildStartReply(service, startSchema.parse(body), asked.nowMs);
  }

  const session = service.sessions.get(sessionSchema.parse(body).sessionID);

  return session === undefined ? MISSING : readSessionReply(asked, session);
}

function buildReply(value: unknown): object {
  return { kind: 'ok', value };
}

function buildStartReply(
  service: ServiceState,
  start: z.output<typeof startSchema>,
  nowMs: number,
): object {
  const madeID = service.made.get(start.key);

  if (madeID !== undefined) {
    return buildReply({ sessionID: madeID, state: service.sessions.get(madeID)?.state ?? 'gone' });
  }

  const session = addSession(service, start.brief);

  service.made.set(start.key, session.sessionID);

  addTouched(service, session, nowMs);

  return buildReply({ sessionID: session.sessionID, state: session.state });
}

function addSession(
  service: ServiceState,
  brief: Pick<CodingSession, 'name' | 'prompt' | 'target'>,
): CodingSession {
  const session: CodingSession = {
    sessionID: `session-${String(service.sessions.size + 1)}`,
    name: brief.name,
    prompt: brief.prompt,
    target: brief.target,
    state: 'running',
    question: null,
    lastReply: null,
    messageRef: null,
    received: [],
  };

  service.sessions.set(session.sessionID, session);

  return session;
}

function addTouched(service: ServiceState, session: CodingSession, nowMs: number): void {
  addEvent(service, session, nowMs, { kind: 'touched' });
}

function addEvent(
  service: ServiceState,
  session: CodingSession,
  nowMs: number,
  said: object,
): void {
  const key = `event-${String(service.trail.length + 1)}`;

  service.trail.push({ key, sessionID: session.sessionID, atMs: nowMs, ...said });
}

const readOptionsSchema = z.object({ prompt: z.boolean() });
const readSchema = z.object({ options: readOptionsSchema });
const textSchema = z.object({ text: z.string() });
const messageSchema = textSchema.extend({ key: z.string() });

function readSessionReply(asked: AskedCall, session: CodingSession): object | null {
  const service = asked.service;
  const call = asked.name;
  const body = asked.body;

  if (call === 'read') {
    const options = readSchema.parse(body).options;

    return buildReply({
      target: session.target,
      name: session.name,
      state: session.state,
      question: session.question,
      lastReply: session.lastReply,
      prompt: options.prompt ? session.prompt : null,
      turns: [],
    });
  }

  if (call === 'steer') {
    session.received.push({ kind: call, text: textSchema.parse(body).text });

    return buildReply(null);
  }

  if (call === 'message') {
    const message = messageSchema.parse(body);
    const messageRef = service.made.get(message.key) ?? `message-${String(service.made.size + 1)}`;

    if (!service.made.has(message.key)) {
      service.made.set(message.key, messageRef);
      session.received.push({ kind: call, text: message.text });

      session.messageRef = messageRef;
    }

    return buildReply({ messageRef });
  }

  if (call === 'stop') {
    session.state = 'ended';

    addTouched(service, session, asked.nowMs);

    return buildReply(null);
  }

  return null;
}

async function waitForAbort(signal: AbortSignal): Promise<void> {
  const aborted = Promise.withResolvers<void>();

  signal.addEventListener('abort', () => {
    aborted.resolve();
  });

  if (!signal.aborted) {
    await aborted.promise;
  }
}

function writeSessionChange(service: ServiceState, change: SessionChange, nowMs: number): void {
  if (change.add === true) {
    addSession(service, {
      name: change.name,
      prompt: 'Paint the shed green.',
      target: 'studio/default',
    });
  }

  const session = [...service.sessions.values()].findLast((one) => one.name === change.name);

  if (session === undefined) {
    throw new Error(`the coding service has no session named ${change.name}`);
  }

  if (change.note !== undefined) {
    addEvent(service, session, nowMs, { kind: 'note', ...change.note });
  }

  if (change.answer !== undefined) {
    if (session.messageRef === null) {
      throw new Error(`no message reached ${change.name}, so it has nothing to answer`);
    }

    addEvent(service, session, nowMs, {
      kind: 'answered',
      messageRef: session.messageRef,
      text: change.answer,
    });
  }

  if (change.state !== undefined) {
    session.state = change.state;
    session.question = change.question ?? null;
    session.lastReply = change.reply ?? session.lastReply;

    addTouched(service, session, nowMs);
  }
}
