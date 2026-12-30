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

const THREAD_ID = 'conversation';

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

  // sends the file to the conversation with a message, and answers the file's ID
  readonly sendUpload: (file: File, text: string) => Promise<string>;

  readonly readMessageText: (messageID: string) => Promise<string | null>;

  // sends the user's message to the conversation, and returns its ID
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

  const readThread = async (beforeMessageID?: string) => {
    const input = {
      threadID: THREAD_ID,
      ...(beforeMessageID === undefined ? {} : { beforeMessageID }),
    };

    const read = await withSession((client) => client.act('conversation.read-thread', input));

    return requireDone(read);
  };

  const sendMessage = async (message: string, files?: string[]) => {
    const read = await readThread();

    const input = {
      threadID: THREAD_ID,
      message,
      membershipVersion: read.thread.membershipVersion,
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
    sendUpload: async (file, text) => {
      const uploaded = await withSession((client) => client.uploadFile(file));

      if (uploaded.kind !== 'uploaded') {
        throw new Error(`nixie answered ${JSON.stringify(uploaded)}`);
      }

      await sendMessage(text, [uploaded.fileID]);

      return uploaded.fileID;
    },
    readMessageText: async (messageID) => {
      let page = await readThread();

      for (;;) {
        const message = page.messages.find((candidate) => candidate.messageID === messageID);

        if (message !== undefined || page.next === null) {
          return message?.text ?? null;
        }

        page = await readThread(page.next);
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
  readonly readMessageCount: () => Promise<number>;
}

// Read the newest messages with a token whose sessions can only read.
export function createReaderClient(url: string, token: string): ReaderClient {
  const client = buildNixieClient({
    baseURL: url,
    fetch: (input, init) => fetch(input, init),
    headers: { [clientHeaderName]: 'verify', authorization: `Bearer ${token}` },
  });

  return {
    readMessageCount: async () => {
      const read = await client.act('conversation.read', { newest: true, limit: 5 });

      return requireDone(read).length;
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
