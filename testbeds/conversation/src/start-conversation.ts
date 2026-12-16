import type { Conversation, MessageFile, Receive, Received } from '@heynixie/conversation';
import { conversation } from '@heynixie/conversation';
import type {
  Actor,
  Clock,
  Feature,
  KeyRing,
  Operation,
  Projection,
  Ref,
  Store,
} from '@heynixie/core';
import { install, operation, start } from '@heynixie/core';
import { openSqliteStore } from '@heynixie/store-sqlite';

export interface ConversationHostOptions {
  readonly dataPath: string;
  readonly keyRing: KeyRing;
  readonly clock: Clock;
  readonly owner: Actor;
  readonly inbox: Conversation;
}

export interface ConversationInstallOptions {
  readonly dataPath: string;
  readonly keyRing: KeyRing;
  readonly clock: Clock;
}

// Starts conversation on a real SQLite file beside two stand-in senders that know nothing of it.
// garden.send records a note, delivers its text in the same transaction, and throws when asked, as a
// sender whose later write failed. garden.forget erases the note, which the delivery copied.
export async function startConversation(options: ConversationHostOptions) {
  const started = await start(async (scope) => ({
    store: await scope.open('store', () => openStore(options.dataPath)),
    keyRing: options.keyRing,
    clock: options.clock,
    features: buildFeatures(options.inbox),
    policy: {
      'conversation.post': allow,
      'conversation.read': allow,
      'conversation.forget': allow,
      'garden.send': allow,
      'garden.forget': allow,
      'doorbell.ring': allow,
      'porch.last-heard': allow,
    },
  }));

  if (started.kind !== 'running') {
    throw new Error(`start failed at ${started.step}: ${started.error}`);
  }

  return {
    running: started,
    client: started.client(options.owner, [
      'conversation.post',
      'conversation.read',
      'conversation.forget',
      'garden.send',
      'garden.forget',
      'doorbell.ring',
      'porch.last-heard',
    ]),
  };
}

// Installs the same features startConversation runs, with one owner, and closes the store.
export function installConversation(options: ConversationInstallOptions): Actor {
  const store = openStore(options.dataPath);

  const installed = install(
    {
      store,
      keyRing: options.keyRing,
      clock: options.clock,
      features: buildFeatures(conversation()),
    },
    [{ role: 'owner' }],
  );

  store.close();

  if (installed.kind !== 'installed') {
    throw new Error(`install refused: ${installed.reason}: ${installed.detail}`);
  }

  const [owner] = installed.actors;

  if (owner === undefined) {
    throw new Error('install made no owner');
  }

  return owner;
}

function openStore(dataPath: string): Store {
  const opened = openSqliteStore(dataPath);

  if (opened.kind !== 'opened') {
    throw new Error(`store at ${dataPath} did not open: ${opened.kind}`);
  }

  return opened.store;
}

function buildFeatures(inbox: Conversation) {
  return [
    inbox,
    buildGarden(inbox.receiveFrom('garden-bot')),
    buildDoorbell(inbox.receiveFrom('front-door')),
    buildPorch(inbox),
  ] as const;
}

interface SendInput {
  readonly key: string;
  readonly text: string;
  readonly noteID: string;
  readonly failAfter: boolean;

  // a file the note refers to, delivered with its text
  readonly file?: MessageFile;
}

interface GardenOperations {
  readonly 'garden.send': Operation<SendInput, Received>;
  readonly 'garden.forget': Operation<{ readonly noteID: string }, number>;
}

// The log needs a projection to list garden.noted. The stand-in keeps no tables, so a test reads the
// note's state from the log.
const notesProjection: Projection = {
  owner: 'garden',
  name: 'notes',
  version: '1',
  kinds: ['garden.noted'],
  reset: () => {},
  apply: () => {},
  forget: () => {},
};

function buildGarden(deliver: Receive): Feature<GardenOperations> {
  return {
    name: 'garden',
    projections: [notesProjection],
    operations: {
      'garden.send': operation<SendInput, Received>({
        parse: (input) =>
          typeof input === 'object' &&
          input !== null &&
          'key' in input &&
          typeof input.key === 'string' &&
          'text' in input &&
          typeof input.text === 'string' &&
          'noteID' in input &&
          typeof input.noteID === 'string' &&
          'failAfter' in input &&
          typeof input.failAfter === 'boolean'
            ? {
                kind: 'valid',
                input: {
                  key: input.key,
                  text: input.text,
                  noteID: input.noteID,
                  failAfter: input.failAfter,
                  ...pickSentFile(input),
                },
              }
            : { kind: 'invalid', issue: 'send key, text, noteID and failAfter' },
        run(tx, input) {
          tx.append({
            kind: 'garden.noted',
            subject: buildNoteRef(input.noteID),
            payload: { text: input.text },
          });

          const received = deliver(tx, {
            key: input.key,
            text: input.text,
            source: buildNoteRef(input.noteID),
            ...(input.file === undefined ? {} : { file: input.file }),
          });

          if (input.failAfter) {
            throw new Error('sender failed after delivery');
          }

          return received;
        },
      }),
      'garden.forget': operation<{ readonly noteID: string }, number>({
        parse: (input) =>
          typeof input === 'object' &&
          input !== null &&
          'noteID' in input &&
          typeof input.noteID === 'string'
            ? { kind: 'valid', input: { noteID: input.noteID } }
            : { kind: 'invalid', issue: 'send noteID' },
        run: (tx, input) => tx.erase({ subject: buildNoteRef(input.noteID) }).erasedEventIDs.length,
      }),
    },
  };
}

// The stand-in trusts its test to send a whole file reference.
function pickSentFile(input: object): { readonly file?: MessageFile } {
  if (!('file' in input) || typeof input.file !== 'object' || input.file === null) {
    return {};
  }

  const file = input.file;

  return 'file' in file &&
    typeof file.file === 'string' &&
    'name' in file &&
    typeof file.name === 'string' &&
    'bytes' in file &&
    typeof file.bytes === 'number' &&
    'mediaType' in file &&
    typeof file.mediaType === 'string'
    ? { file: { file: file.file, name: file.name, bytes: file.bytes, mediaType: file.mediaType } }
    : {};
}

function buildNoteRef(noteID: string): Ref {
  return { type: 'garden.note', id: noteID };
}

// A second sender, so a test can show that two senders may reuse one key.
function buildDoorbell(
  deliver: Receive,
): Feature<{ readonly 'doorbell.ring': Operation<{ readonly key: string }, Received> }> {
  return {
    name: 'doorbell',
    operations: {
      'doorbell.ring': operation<{ readonly key: string }, Received>({
        parse: (input) =>
          typeof input === 'object' &&
          input !== null &&
          'key' in input &&
          typeof input.key === 'string'
            ? { kind: 'valid', input: { key: input.key } }
            : { kind: 'invalid', issue: 'send key' },
        run: (tx, input) => deliver(tx, { key: input.key, text: 'Parcel at the door' }),
      }),
    },
  };
}

// A reader of conversation's last-message time, as a feature that waits for a quiet owner would be.
function buildPorch(inbox: Conversation): Feature<{
  readonly 'porch.last-heard': Operation<{ readonly actorID: string }, number | null>;
}> {
  return {
    name: 'porch',
    operations: {
      'porch.last-heard': operation<{ readonly actorID: string }, number | null>({
        parse: (input) =>
          typeof input === 'object' &&
          input !== null &&
          'actorID' in input &&
          typeof input.actorID === 'string'
            ? { kind: 'valid', input: { actorID: input.actorID } }
            : { kind: 'invalid', issue: 'send actorID' },
        run: (tx, input) => inbox.readLastMessageAtMs(tx, input.actorID),
      }),
    },
  };
}

function allow() {
  return { kind: 'allow' } as const;
}
