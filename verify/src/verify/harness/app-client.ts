import { buildNixieClient, clientHeaderName } from '@heynixie/contract';
import type {
  ActAnswerOf,
  NixieClient,
  OperationName,
  OutputOf,
  WireEvent,
} from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import type { FollowedEvent } from './types.ts';

interface HeldAction {
  readonly shortID: string;
  readonly operation: string;
}

export interface AppClient {
  readonly readDeviceNames: () => Promise<readonly string[]>;

  // each action that waits for the user's answer, by its question's short ID
  readonly readHeldActions: () => Promise<readonly HeldAction[]>;

  // each event after seq, in the order nixie wrote them, until the signal aborts
  readonly followEvents: (seq: number, signal: AbortSignal) => AsyncGenerator<FollowedEvent>;

  // The thread that the harness sends to, or null before it opened one. The read waits for a thread
  // that the harness is opening, because nixie sends that thread's events before it answers.
  readonly readThreadID: () => Promise<string | null>;

  // sends the file to the harness's thread with a message, and answers the file's ID
  readonly sendUpload: (file: File, text: string) => Promise<string>;

  readonly readMessageText: (messageID: string) => Promise<string | null>;

  // sends the user's message to the harness's thread, which it opens with the first one, and
  // returns the message's ID
  readonly writeMessage: (text: string) => Promise<string>;

  // writes the first persona, and leaves alone one that the user has edited or cleared
  readonly writeFirstPersona: (text: string) => Promise<void>;
}

// Every call the harness makes to nixie's API is in this file, so a change of the API changes this
// file and no command.
export async function createAppClient(
  url: string,
  issueCode: () => Promise<string>,
  sendRequest: (url: string, init: RequestInit) => Promise<Response>,
): Promise<AppClient> {
  const build = (headers: Readonly<Record<string, string>>) =>
    buildNixieClient({
      baseURL: url,
      fetch: sendRequest,
      headers: { [clientHeaderName]: 'verify', ...headers },
    });

  const enrol = async () => {
    const enrolled = await build({}).session.enrol({
      clientActionID: crypto.randomUUID(),
      code: await issueCode(),
      deviceName: 'verify harness',
      tokenDelivery: 'bearer',
    });

    return build({ authorization: `Bearer ${z.string().parse(enrolled.token)}` });
  };

  let current = await enrol();

  let renewal: Promise<NixieClient> | undefined;

  const withSession = async <Result>(
    call: (client: NixieClient) => Promise<Result>,
  ): Promise<Result> => {
    const session = current;

    try {
      return await call(session);
    } catch (error) {
      if (!isRecord(error) || error['code'] !== 'UNAUTHORIZED') {
        throw error;
      }

      if (current === session) {
        renewal ??= enrol();

        try {
          current = await renewal;
        } finally {
          renewal = undefined;
        }
      }

      return call(current);
    }
  };

  // the thread that this harness opened, which the user reads as any other
  let ownThreadID: string | null = null;

  // Resolves once no thread is being opened.
  let opening = Promise.resolve();

  const readThread = (threadID: string, beforeMessageID?: string) => {
    const input = {
      threadID,
      ...(beforeMessageID === undefined ? {} : { beforeMessageID }),
    };

    return withSession((client) => client.act('conversation.read-thread', input));
  };

  const createThread = async (message: string, files?: string[]) => {
    const clientActionID = crypto.randomUUID();
    const input = { message, ...(files === undefined ? {} : { files }) };
    const answered = Promise.withResolvers<void>();

    opening = answered.promise;

    try {
      const created = await withSession((client) =>
        client.act('conversation.create-thread', input, { clientActionID }),
      );

      const receipt = requireDone(created);

      ownThreadID = receipt.threadID;

      return receipt.messageID;
    } finally {
      answered.resolve();
    }
  };

  const sendMessage = async (message: string, files?: string[]) => {
    const threadID = ownThreadID;
    const read = threadID === null ? null : await readThread(threadID);

    // A reset of the data takes the thread with it, so the next message opens another.
    if (threadID === null || read === null || read.kind !== 'done') {
      return createThread(message, files);
    }

    const input = {
      threadID,
      message,
      membershipVersion: read.value.thread.membershipVersion,
      ...(files === undefined ? {} : { files }),
    };

    const clientActionID = crypto.randomUUID();

    const sent = await withSession((client) =>
      client.act('conversation.send', input, { clientActionID }),
    );

    return requireDone(sent).messageID;
  };

  return {
    readDeviceNames: async () => {
      const listed = await withSession((client) => client.act('devices.list', {}));

      return requireDone(listed).map((device) => device.deviceName ?? '');
    },
    readHeldActions: async () => {
      const listed = await withSession((client) =>
        client.act('kernel.questions', { state: 'open' }),
      );

      return requireDone(listed);
    },
    followEvents: async function* followEvents(seq, signal) {
      const events = await withSession((client) => client.follow({ afterSeq: seq }, { signal }));

      for await (const live of events) {
        if (live.kind === 'event') {
          yield toFollowedEvent(live.event);
        }
      }
    },
    readThreadID: async () => {
      await opening;

      return ownThreadID;
    },
    sendUpload: async (file, text) => {
      const uploaded = await withSession((client) => client.uploadFile(file));

      if (uploaded.kind !== 'uploaded') {
        throw new Error(`nixie answered ${JSON.stringify(uploaded)}`);
      }

      await sendMessage(text, [uploaded.fileID]);

      return uploaded.fileID;
    },
    readMessageText: async (messageID) => {
      if (ownThreadID === null) {
        return null;
      }

      const threadID = ownThreadID;

      const latest = await readThread(threadID);

      let page = requireDone(latest);

      for (;;) {
        const message = page.messages.find((candidate) => candidate.messageID === messageID);

        if (message !== undefined || page.next === null) {
          return message?.text ?? null;
        }

        const earlier = await readThread(threadID, page.next);

        page = requireDone(earlier);
      }
    },
    writeMessage: (text) => sendMessage(text),
    writeFirstPersona: async (text) => {
      const read = await withSession((client) =>
        client.act('instructions.read', { prompt: 'persona' }),
      );

      // a persona that the user cleared has a version too, and an edit alone would write over it
      if (requireDone(read).version !== null) {
        return;
      }

      const written = await withSession((client) =>
        client.act('instructions.edit', { prompt: 'persona', version: null, body: text }),
      );

      // the user wrote one since the read
      if (written.kind === 'refused' && written.refusal.kind === 'stale') {
        return;
      }

      requireDone(written);
    },
  };
}

export interface ReaderClient {
  readonly readThreadCount: () => Promise<number>;
}

// Reads the latest threads with a token whose sessions can only read.
export function createReaderClient(url: string, token: string): ReaderClient {
  const client = buildNixieClient({
    baseURL: url,
    fetch: (input, init) => fetch(input, init),
    headers: { [clientHeaderName]: 'verify', authorization: `Bearer ${token}` },
  });

  return {
    readThreadCount: async () => {
      const read = await client.act('conversation.list', {});

      return requireDone(read).items.length;
    },
  };
}

function requireDone<Name extends OperationName>(result: ActAnswerOf<Name>): OutputOf<Name> {
  if (result.kind !== 'done') {
    throw new Error(`nixie answered ${JSON.stringify(result)}`);
  }

  return result.value;
}

const clearSchema = z.looseObject({
  threadID: z.string().exactOptional(),
  inboxID: z.string().exactOptional(),
  name: z.string().exactOptional(),
  outcome: z.string().exactOptional(),
});

function toFollowedEvent(event: WireEvent): FollowedEvent {
  const clear = clearSchema.safeParse(event.clear).data;
  const isThread = event.subject.type.endsWith('.thread');

  return {
    sequence: event.seq,
    kind: event.eventKind,
    subject: event.subject,
    threadID: clear?.threadID ?? (isThread ? event.subject.id : null),
    inboxID: clear?.inboxID ?? null,
    note: clear?.name ?? clear?.outcome ?? null,
  };
}
