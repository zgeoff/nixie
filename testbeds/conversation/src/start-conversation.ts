import type { Conversation, Receive, Received } from '@heynixie/conversation';
import { conversation } from '@heynixie/conversation';
import type { Actor, Clock, Feature, KeyRing, Operation, Ref, Store } from '@heynixie/core';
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
// garden.send hands one item to its receiver inside the call's transaction, then throws when asked,
// as a sender would whose own later write failed. garden.forget erases the record the item copied.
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
  ] as const;
}

interface SendInput {
  readonly key: string;
  readonly text: string;
  readonly noteID: string;
  readonly failAfter: boolean;
}

interface GardenOperations {
  readonly 'garden.send': Operation<SendInput, Received>;
  readonly 'garden.forget': Operation<{ readonly noteID: string }, number>;
}

function buildGarden(deliver: Receive): Feature<GardenOperations> {
  return {
    name: 'garden',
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
                },
              }
            : { kind: 'invalid', issue: 'send key, text, noteID and failAfter' },
        run(tx, input) {
          const received = deliver(tx, {
            key: input.key,
            text: input.text,
            source: buildNoteRef(input.noteID),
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

function allow() {
  return { kind: 'allow' } as const;
}
