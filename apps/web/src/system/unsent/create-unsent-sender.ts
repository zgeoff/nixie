import { match } from 'ts-pattern';
import { runWithinLimit } from '../act/run-within-limit.ts';
import type { NixieClient } from '../types.ts';
import { pickField } from '../utils/pick-field.ts';
import type { MessageSend } from './build-message-send.ts';
import { buildRenamedMessage } from './build-renamed-message.ts';
import { buildUnsentMessage } from './build-unsent-message.ts';
import { buildWrittenMessage } from './build-written-message.ts';
import { KEPT_POSTS, SIGNED_OUT_KEY } from './constants.ts';
import { createFileWrite } from './create-file-write.ts';
import { createUnsentStore } from './create-unsent-store.ts';
import { describeUploadRefusal } from './describe-upload-refusal.ts';
import { formatThing } from './format-thing.ts';
import { isFileGone } from './is-file-gone.ts';
import { pickNextStep } from './pick-next-step.ts';
import type { NextStep } from './pick-next-step.ts';
import { pickRetryDelay } from './pick-retry-delay.ts';
import { pickSendOutcome } from './pick-send-outcome.ts';
import { pickUnsentState } from './pick-unsent-state.ts';
import { pickUploadLimit } from './pick-upload-limit.ts';
import type {
  UnsentDraft,
  UnsentEntry,
  UnsentMessage,
  UnsentPost,
  UnsentRefusal,
  UnsentSender,
} from './types.ts';

export interface UnsentSenderOptions {
  readonly nixie: NixieClient;
  readonly sessionID: string;

  // every operation that posts a message, from the modules of this distribution
  readonly sends: readonly MessageSend[];

  // runs when nixie refuses the session
  readonly onSignedOut: () => void;
}

type Step = Extract<NextStep, { kind: 'look' | 'upload' | 'post' }>;

// Sends the messages you wrote, one after another for each thing they are about, and one tab at a
// time. A message keeps its ID until nixie answers, so nixie posts it once however often it goes
// out, also after a reload or from another tab.
export function createUnsentSender(options: UnsentSenderOptions): UnsentSender {
  const nixie = options.nixie;
  const storage = nixie.storage;
  const store = createUnsentStore(storage);
  const deadline = { startTimer: nixie.startLastingTimer };

  // the messages nixie has not begun to post, because this page wrote them or nixie said so
  const looked = new Set<string>();
  const sending = new Set<string>();
  const forgotten = new Set<unknown>();

  let posted: UnsentEntry[] = [];

  // The files that this page holds until the browser's database does, and the writes still going on.
  const files = new Map<string, readonly File[]>();
  const writes = new Map<string, ReturnType<typeof createFileWrite>>();
  const rounds = new Map<string, 'running' | 'again'>();
  const timers = new Map<string, () => void>();
  const listeners = new Set<() => void>();

  const state = { isOpen: false, asks: 0, rechecks: 0, entries: new Array<UnsentEntry>() };
  const pickView = () => ({ sessionID: options.sessionID, nowMs: nixie.now(), looked });

  const addPosted = (message: UnsentMessage, post: UnsentPost): void => {
    if (posted.every((entry) => entry.message.clientActionID !== message.clientActionID)) {
      posted.push({ message, state: 'sent', isFromOtherSession: false, isStored: true, ...post });

      posted = posted.slice(-KEPT_POSTS);
    }
  };

  const refresh = (reopened = false): void => {
    if (nixie.page.isShown()) {
      for (const entry of state.entries) {
        const id = entry.message.clientActionID;
        const post = entry.state === 'sent' ? null : store.readPost(id);

        if (post !== null && findMessage(id) === undefined) {
          addPosted(entry.message, post);
        }
      }
    }

    posted = posted.filter(
      (entry) =>
        entry.message.about !== null ||
        (!reopened && !forgotten.has(pickField(entry.value, 'messageID'))),
    );

    const waiting = store.list().map((message) => ({
      message,
      state: sending.has(message.clientActionID)
        ? ('sending' as const)
        : pickUnsentState(message, pickView()),
      isFromOtherSession: message.sessionID !== options.sessionID,
      isStored: store.isStored(message.clientActionID),
    }));

    if (waiting.length === 0) {
      forgotten.clear();
    }

    state.entries = [...waiting, ...posted];

    for (const listener of listeners) {
      listener();
    }
  };

  const update = (message: UnsentMessage, change: Partial<UnsentMessage>): void => {
    store.update(message.clientActionID, change);

    refresh();
  };

  const refuse = (message: UnsentMessage, refusal: UnsentRefusal): void => {
    update(message, { refusal, retryAtMs: null });
  };

  const settlePost = (message: UnsentMessage, post: UnsentPost): void => {
    void removeFiles(message);

    if (
      storage.read(SIGNED_OUT_KEY) === options.sessionID ||
      (message.about === null && forgotten.has(pickField(post.value, 'messageID')))
    ) {
      store.remove(message.clientActionID);
    } else if (findMessage(message.clientActionID) !== undefined) {
      addPosted(message, post);

      store.settle(message.clientActionID, post);
    }
  };

  const removeMessage = (message: UnsentMessage): void => {
    store.remove(message.clientActionID);
    void removeFiles(message);
  };

  // Files that stay behind go when you sign out, and no page shows them.
  const removeFiles = async (message: UnsentMessage): Promise<void> => {
    writes.get(message.filesID)?.resolve();
    files.delete(message.filesID);

    if (message.files.length === 0) {
      return;
    }

    try {
      await storage.files.remove(message.filesID);
    } catch (error) {
      globalThis.reportError(error);
    }
  };

  const endSession = (): void => {
    state.isOpen = false;

    options.onSignedOut();
  };

  const checkSession = async (): Promise<boolean> => {
    const current = await runWithinLimit(deadline, { operation: 'session.current' }, () =>
      nixie.client.session.current({}),
    );

    if (current.sessionID !== options.sessionID) {
      endSession();

      return false;
    }

    return true;
  };

  const lookUp = async (message: UnsentMessage, send: MessageSend): Promise<void> => {
    const rechecksSoFar = state.rechecks;

    const found = await runWithinLimit(deadline, message, () =>
      send.readPosted(nixie.client, message.clientActionID),
    );

    // Another tab may have signed in anew, and that session knows nothing of the ID. Asked last, so
    // the answer above came from this session.
    if (!(await checkSession())) {
      return;
    }

    if (found === 'forgotten') {
      removeMessage(message);
    } else if (found === null) {
      looked.add(message.clientActionID);

      if (message.refusal?.kind === 'asked' && message.failures > 0) {
        update(message, { failures: 0, retryAtMs: null });
      }
    } else if (rechecksSoFar === state.rechecks) {
      // otherwise it may be forgotten since, and the round asks again
      settlePost(message, { value: found.value, isEarlier: !sending.has(message.clientActionID) });
    }
  };

  const uploadNext = async (message: UnsentMessage): Promise<void> => {
    const kept = await readFiles(message);

    const index = message.files.findIndex((file) => file.uploadedAs === null);
    const next = kept[index];

    if (next === undefined || kept.length !== message.files.length) {
      refuse(message, {
        kind: 'files-missing',
        reason: 'This browser no longer has its files. Write it again with them.',
      });

      return;
    }

    const answer = await runWithinLimit(
      deadline,
      { operation: 'files.upload', limitMs: pickUploadLimit(next.size, message.failures) },
      (signal) => nixie.client.uploadFile(next, { signal }),
    );

    if (answer.kind === 'refused') {
      refuse(message, { kind: 'refused', reason: describeUploadRefusal(answer.result) });

      return;
    }

    update(message, {
      files: message.files.map((file, at) =>
        at === index ? { ...file, uploadedAs: answer.fileID } : file,
      ),
    });

    await checkSession();
  };

  const readFiles = async (message: UnsentMessage): Promise<readonly File[]> => {
    const own = files.get(message.filesID);

    if (own !== undefined) {
      return own;
    }

    try {
      return await storage.files.read(message.filesID);
    } catch {
      return [];
    }
  };

  const post = async (message: UnsentMessage, send: MessageSend): Promise<void> => {
    // A post given up at its limit is never aborted, because nixie may be posting it.
    const value = await runWithinLimit(deadline, message, () =>
      send.post(nixie.client, buildWrittenMessage(message), message.clientActionID),
    );

    if (message.about !== null || looked.has(message.clientActionID)) {
      settlePost(message, { value, isEarlier: false });
    } else {
      await lookUp(message, send);
    }
  };

  // Gives a message a new ID, because nixie answered under the old one or this session never made it.
  // Two tabs that do so at once pick the same ID, so it still posts once.
  const rename = (message: UnsentMessage, change: Partial<UnsentMessage>): void => {
    if (findMessage(message.clientActionID) === undefined) {
      return;
    }

    const renamed = buildRenamedMessage(message, options.sessionID, change);

    if (store.isStored(message.clientActionID)) {
      store.put(renamed);
    } else {
      store.hold(renamed);
    }

    store.remove(message.clientActionID);
  };

  const settleFailure = (message: UnsentMessage, error: unknown): void => {
    if (isFileGone(error) && message.files.length > 0 && !message.hasUploadedAgain) {
      rename(message, { hasUploadedAgain: true });

      return;
    }

    match(pickSendOutcome(error))
      .with({ status: 'unanswered' }, () => {
        const failures = message.failures + 1;

        // nixie may have posted it, so ask before it goes out again
        looked.delete(message.clientActionID);

        update(message, { failures, retryAtMs: nixie.now() + pickRetryDelay(failures) });
      })
      .with({ status: 'forgotten' }, removeMessage.bind(undefined, message))
      .with({ status: 'signed-out' }, endSession)
      .with({ status: 'unknown' }, (unknown) => {
        refuse(message, { kind: 'maybe-sent', reason: unknown.reason });
      })
      .with({ status: 'refused' }, (refused) => {
        refuse(message, { kind: refused.isHeld ? 'asked' : 'refused', reason: refused.reason });
      })
      .exhaustive();
  };

  const runStep = async (step: Step): Promise<void> => {
    const message = step.message;
    const send = options.sends.find((candidate) => candidate.operation === message.operation);

    if (send === undefined) {
      // nothing can ask about it, so the round goes on without it
      looked.add(message.clientActionID);

      refuse(message, {
        kind: 'refused',
        reason: 'This nixie no longer has the feature it was written to.',
      });

      return;
    }

    if (step.kind !== 'look') {
      sending.add(message.clientActionID);

      refresh();
    }

    const asksSoFar = state.asks;

    try {
      await match(step.kind)
        .with('look', () => lookUp(message, send))
        .with('upload', () => uploadNext(message))
        .with('post', () => post(message, send))
        .exhaustive();
    } catch (error) {
      if (message.refusal !== null) {
        looked.add(message.clientActionID);
      }

      if (
        message.refusal === null ||
        message.refusal.kind === 'asked' ||
        pickSendOutcome(error).status !== 'unanswered'
      ) {
        settleFailure(message, error);
      }
    } finally {
      sending.delete(message.clientActionID);

      // an answer from before something ended or was forgotten may be out of date
      if (asksSoFar !== state.asks) {
        looked.delete(message.clientActionID);
      }

      refresh();
    }
  };

  const listAbout = (thing: string): readonly UnsentMessage[] =>
    store.list().filter((message) => formatThing(message.about) === thing);

  const sendWaiting = async (thing: string): Promise<void> => {
    while (state.isOpen && !nixie.sessionSignal.aborted) {
      const step = pickNextStep(listAbout(thing), pickView());

      if (step.kind === 'none') {
        refresh();

        return;
      }

      if (step.kind === 'wait') {
        startTimer(thing, step.untilMs - nixie.now());

        return;
      }

      // A message is stored before it first goes out, and you can discard it meanwhile.
      await (writes.get(step.message.filesID)?.promise ?? runStep(step));
    }
  };

  const startTimer = (thing: string, delayMs: number): void => {
    timers.get(thing)?.();

    const stop = nixie.startTimer(() => {
      timers.delete(thing);

      runRound(thing);
    }, delayMs);

    timers.set(thing, stop);
  };

  const runRound = (thing: string): void => {
    if (!state.isOpen) {
      return;
    }

    if (rounds.has(thing)) {
      rounds.set(thing, 'again');

      return;
    }

    if (pickNextStep(listAbout(thing), pickView()).kind === 'none') {
      // one that waited may have grown old meanwhile
      refresh();

      return;
    }

    rounds.set(thing, 'running');
    void runTurn(thing);
  };

  const runTurn = async (thing: string): Promise<void> => {
    try {
      await storage.runExclusive(`nixie.unsent/${options.sessionID}/${thing}`, () =>
        sendWaiting(thing),
      );
    } finally {
      const isAsked = rounds.get(thing) === 'again';

      rounds.delete(thing);

      if (isAsked) {
        runRound(thing);
      }
    }
  };

  const runAll = (reopened = false): void => {
    refresh(reopened);

    for (const thing of new Set(store.list().map((message) => formatThing(message.about)))) {
      runRound(thing);
    }
  };

  const writeWithFiles = async (message: UnsentMessage, given: readonly File[]): Promise<void> => {
    try {
      await storage.files.write(message.filesID, given);

      const ended =
        storage.read(SIGNED_OUT_KEY) === options.sessionID || nixie.sessionSignal.aborted;

      if (ended || findMessage(message.clientActionID) === undefined) {
        removeMessage(message);
      } else {
        store.put(message);

        if (store.isStored(message.clientActionID)) {
          files.delete(message.filesID);
        } else {
          await storage.files.remove(message.filesID);
        }
      }
    } catch {
      // the message stays in this page alone, and says so
    } finally {
      writes.get(message.filesID)?.resolve();
      writes.delete(message.filesID);

      refresh();
    }
  };

  const add = (draft: UnsentDraft): void => {
    const given = draft.files ?? [];
    const previous = [...store.list(), ...posted.map((entry) => entry.message)];

    const message = buildUnsentMessage(draft, previous, {
      sessionID: options.sessionID,
      writtenAtMs: nixie.now(),
      clientActionID: crypto.randomUUID(),
      zone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
    });

    looked.add(message.clientActionID);

    if (given.length === 0) {
      store.put(message);
    } else {
      store.hold(message);
      files.set(message.filesID, given);
      writes.set(message.filesID, createFileWrite());
      void writeWithFiles(message, given);
    }

    refresh();
    runRound(formatThing(draft.about));
  };

  const findMessage = (clientActionID: string): UnsentMessage | undefined =>
    store.list().find((message) => message.clientActionID === clientActionID);

  const send: UnsentSender['send'] = (clientActionID, fields) => {
    const message = findMessage(clientActionID);

    if (message === undefined) {
      return;
    }

    match(pickUnsentState(message, pickView()))
      .with('waiting', 'held', () => {
        if (message.sessionID === options.sessionID) {
          store.update(clientActionID, { isChosen: true, retryAtMs: null });
        } else {
          rename(message, { isChosen: true, hasUploadedAgain: false });
        }
      })
      .with('refused', () => {
        const updated = fields === undefined ? {} : { fields };

        rename(message, { isChosen: true, hasUploadedAgain: false, ...updated });
      })
      .with('asked', 'maybe-sent', 'files-missing', () => {})
      .exhaustive();

    refresh();
    runRound(formatThing(message.about));
  };

  const discard = (clientActionID: string): void => {
    const message = state.entries.find(
      (entry) => entry.message.clientActionID === clientActionID,
    )?.message;

    store.discard(message?.filesID ?? clientActionID);

    if (message !== undefined) {
      void removeFiles(message);
    }

    refresh();
  };

  const retry = (messages: readonly UnsentMessage[]): void => {
    for (const message of messages) {
      if (message.retryAtMs !== null) {
        store.update(message.clientActionID, { retryAtMs: null });
      }
    }

    runAll();
  };

  return {
    readFiles,
    list: () => state.entries,
    subscribe: (onChange) => {
      listeners.add(onChange);

      return () => void listeners.delete(onChange);
    },
    add,
    send,
    discard,
    wake: () => {
      retry(store.list());
    },
    lookAtAsked: () => {
      state.asks += 1;

      const asked = store.list().filter((message) => message.refusal?.kind === 'asked');

      asked.forEach((message) => void looked.delete(message.clientActionID));

      retry(asked);
    },
    lookAgain: (messageID) => {
      state.rechecks += 1;
      state.asks += 1;

      if (typeof messageID === 'string') {
        forgotten.add(messageID);
      }

      for (const id of looked) {
        if (typeof messageID !== 'string' || !sending.has(id)) {
          looked.delete(id);
        }
      }

      runAll(messageID === undefined);
    },
    start: () => {
      state.isOpen = true;

      const stopListening = storage.subscribe(() => {
        // you signed out in another tab
        if (storage.read(SIGNED_OUT_KEY) === options.sessionID && state.isOpen) {
          for (const message of store.list()) {
            if (message.sessionID === options.sessionID) {
              removeMessage(message);
            }
          }

          endSession();

          return;
        }

        runAll();
      });

      runAll();

      return () => {
        state.isOpen = false;

        stopListening();

        for (const stopTimer of timers.values()) {
          stopTimer();
        }

        timers.clear();
      };
    },
  };
}
