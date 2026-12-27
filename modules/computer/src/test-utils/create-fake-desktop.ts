import {
  encodeMessage,
  encodeScreenBytes,
  parseFrame,
  toGuestMessage,
} from '@heynixie/computer-wire';
import type {
  FromGuest,
  Front,
  GuestAsk,
  GuestPage,
  GuestReply,
  Hello,
  NixieAnswer,
  PageControl,
} from '@heynixie/computer-wire';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import type { ExecStream, Guest, SandboxRuntime } from '@heynixie/sandbox';
import { createFakeRuntime } from '@heynixie/sandboxes/test-utils';
import type { FakeRuntime } from '@heynixie/sandboxes/test-utils';
import invariant from 'tiny-invariant';
import { isExpected } from './is-expected.ts';
import { isInFront } from './is-in-front.ts';
import { makeScreenAnswerer } from './make-screen-answerer.ts';
import type { FakeScreen, ScreenAnswerer } from './make-screen-answerer.ts';

export interface FakePage extends Partial<GuestPage> {
  // Where a click on each control leads, by the control's name. A control left out keeps the page.
  readonly leadsTo?: Readonly<Record<string, string>>;

  // The frames in the page, whose words come after its own.
  readonly framed?: readonly { readonly origin: string; readonly text: string }[];
}

interface FakeTab {
  readonly tab: string;
  address: string;
  page: number;

  // what was typed into each control of the page
  readonly values: Map<string, string>;
}

interface Connection {
  readonly hello: Hello;
  readonly push: (message: FromGuest) => void;
  readonly pushScreen: (bytes: Uint8Array) => void;
  isWatching: boolean;
  readonly answers: Map<number, (answer: NixieAnswer) => void>;
}

interface FakeState {
  // which guest runs, and the number of its next tab
  guest: number;
  firstTab: number | null;
  nextQuestion: number;
  last: Connection | null;
}

export interface FakeDesktop {
  beforeWatch?: () => Promise<void>;
  readonly runtime: SandboxRuntime;
  readonly fake: FakeRuntime;

  // The pages of the web, by address. An address left out is unreachable.
  readonly web: Map<string, FakePage>;

  // The files of the desktop, by path.
  readonly files: Map<string, Uint8Array>;

  // The window in front. Null shows the newest tab.
  front: Front | null;

  // The origins that the browser's windows show, the one in front left out.
  shown: string[];

  // Everything nixie asked, oldest first.
  readonly asked: GuestAsk[];
  readonly hellos: Hello[];

  // The number of each ask that nixie gave up on.
  readonly gaveUp: number[];
  readonly connections: Set<Connection>;
  readonly tabs: Map<string, FakeTab>;

  // Whether nothing was ever on the disk. The first hello takes it.
  isNewDisk: boolean;
  isEarlierGuest: boolean;

  // Answers an ask in the guest's place, or null to let the guest answer. A promise that never
  // settles is a silent guest.
  reply: (ask: GuestAsk) => GuestReply | Promise<GuestReply | null> | null;

  // Asks nixie a question on the connection that asked last, as a page with a typed secret does.
  readonly question: (
    question: Extract<FromGuest, { kind: 'question' }>['question'],
  ) => Promise<NixieAnswer>;

  // Tells nixie something on the connection that asked last.
  readonly say: (message: FromGuest) => void;

  // Ends the guest, as a sleep or a crash does. The next connection starts another.
  readonly end: () => void;

  // What the screen shows to each page that watches, once that page asks for it. Null leaves the
  // screen silent, for a test that sends its bytes itself. A watch reads it as it opens.
  screen: FakeScreen | null;

  // Sends bytes of the screen to every page that watches.
  readonly pushScreen: (bytes: Uint8Array) => void;

  // What pages sent to the screen, in order.
  readonly typed: Uint8Array[];

  // Reads a tab as the guest would.
  readonly readPage: (tab: string) => GuestPage;
}

const TAB_LIMIT = 5;

// A sandbox runtime whose one sandbox runs a guest in memory: it opens pages of a made-up web, keeps
// tabs and values, and answers as the real guest does.
export async function createFakeDesktop(
  fake: FakeRuntime = createFakeRuntime(['none', 'public']),
): Promise<FakeDesktop> {
  const picture = await encodeTestPicture({ width: 64, height: 40 }, 'jpeg');

  const base64 = picture.toBase64();
  const state: FakeState = { guest: 1, firstTab: null, nextQuestion: 1, last: null };

  const buildPage = (
    tab: FakeTab,
    withPicture: boolean,
    withheld: readonly string[] = [],
  ): GuestPage => {
    const found = desktop.web.get(tab.address);

    invariant(found !== undefined, () => `no page is made up for ${tab.address}`);

    const { leadsTo: _leadsTo, framed = [], text = 'words', ...page } = found;
    const read = framed.filter((frame) => !withheld.includes(frame.origin));

    return {
      tab: tab.tab,
      page: tab.page,
      address: tab.address,
      status: 200,
      title: 'A page',
      text: [text, ...read.map((frame) => frame.text)].join('\n'),
      frames: framed.map((frame) => frame.origin),
      fields: [],
      total: null,
      challenge: null,
      blocked: null,
      ...page,
      controls: (page.controls ?? []).map((control) => withTyped(control, tab)),
      picture: withPicture ? { base64, width: 1280, height: 800 } : null,
    };
  };

  const answerPage = (tab: FakeTab, withPicture: boolean, isAtEnd: boolean | null = null) =>
    ({
      kind: 'page',
      page: buildPage(tab, withPicture),
      isAtEnd,
      front: buildFront(tab),
    }) as const;

  const readFront = (): Front => {
    const tab = [...desktop.tabs.values()].at(-1);

    return (
      desktop.front ??
      (tab === undefined ? { kind: 'other', window: '', title: '' } : buildFront(tab))
    );
  };

  const answerAsk = (ask: GuestAsk): GuestReply => {
    if (ask.kind === 'open') {
      if (!desktop.web.has(ask.url)) {
        return stop('unreachable');
      }

      if (desktop.tabs.size >= TAB_LIMIT) {
        return stop('too-many-tabs');
      }

      const number = state.firstTab ?? 1;

      const tab: FakeTab = {
        tab: `t${String(number)}`,
        address: ask.url,
        page: 1,
        values: new Map(),
      };

      state.firstTab = number + 1;

      desktop.tabs.set(tab.tab, tab);

      return answerPage(tab, ask.withPicture);
    }

    if (ask.kind === 'read-file') {
      const bytes = desktop.files.get(ask.path);

      return bytes === undefined ? stop('missing') : { kind: 'file', base64: bytes.toBase64() };
    }

    if (ask.kind === 'write-file') {
      desktop.files.set(ask.path, new TextEncoder().encode(ask.text));

      return { kind: 'done' };
    }

    if (ask.kind === 'hand-back') {
      return {
        kind: 'handed-back',
        origins: ['https://tide.example', 'http://reef.example'],
        tabs: [...desktop.tabs.values()].map((tab) => ({
          tab: tab.tab,
          origin: new URL(tab.address).origin,
        })),
        hasRestarted: false,
        front: readFront(),
        text: 'what the window says',
        frames: [],
      };
    }

    if (ask.kind === 'run') {
      return {
        kind: 'ran',
        exitCode: 0,
        hasTimedOut: false,
        stdout: { text: `ran ${ask.command}`, isCut: false },
        stderr: { text: '', isCut: false },
        seconds: 0.1,
      };
    }

    if (
      ask.kind === 'screen' ||
      ask.kind === 'screen-click' ||
      ask.kind === 'screen-type' ||
      ask.kind === 'screen-scroll'
    ) {
      const front = readFront();

      return ask.kind === 'screen' || isInFront(front, ask.expect)
        ? {
            kind: 'screen',
            picture: { base64, width: 1280, height: 800 },
            front,
            shown: [...desktop.shown],
          }
        : stop('moved');
    }

    if (!('tab' in ask)) {
      return { kind: 'done' };
    }

    const tab = desktop.tabs.get(ask.tab);

    if (tab === undefined) {
      return stop('gone');
    }

    if (ask.kind === 'close') {
      desktop.tabs.delete(ask.tab);

      return { kind: 'done' };
    }

    if (ask.kind === 'navigate') {
      if (!desktop.web.has(ask.url)) {
        return stop('unreachable');
      }

      goTo(tab, ask.url);

      return answerPage(tab, ask.withPicture);
    }

    if (ask.kind === 'reload') {
      goTo(tab, tab.address);

      return answerPage(tab, ask.withPicture);
    }

    if (ask.kind === 'read') {
      return {
        kind: 'page',
        page: buildPage(tab, ask.withPicture, ask.withheld),
        isAtEnd: null,
        front: buildFront(tab),
      };
    }

    if (ask.kind === 'scroll') {
      return answerPage(tab, ask.withPicture, true);
    }

    if (ask.page !== tab.page) {
      return stop('changed', tab);
    }

    if (ask.kind === 'solve') {
      goTo(tab, tab.address);

      return answerPage(tab, ask.withPicture);
    }

    const page = buildPage(tab, false);

    const control =
      'control' in ask
        ? page.controls.find((candidate) => isExpected(candidate, ask.control, ask.expect))
        : undefined;

    if (control === undefined) {
      return stop('changed', tab);
    }

    if (ask.kind === 'picture-control') {
      return {
        kind: 'picture',
        picture: { base64, width: 100, height: 20 },
        front: buildFront(tab),
        shown: [new URL(tab.address).origin, ...page.frames],
      };
    }

    if (ask.kind === 'download') {
      return {
        kind: 'downloaded',
        from: new URL(control.address ?? tab.address).origin,
        path: 'downloads/tides.csv',
        bytes: 12,
        page: buildPage(tab, true),
        front: buildFront(tab),
      };
    }

    if (ask.kind === 'fill') {
      tab.values.set(ask.control, ask.value);
    }

    const next = desktop.web.get(tab.address)?.leadsTo?.[control.control];
    const isPressed = ask.kind === 'click' || (ask.kind === 'fill' && ask.isSubmitted);

    if (next !== undefined && isPressed) {
      goTo(tab, next);
    }

    return answerPage(tab, 'withPicture' in ask && ask.withPicture);
  };

  const connect = (): ExecStream => {
    const waiting: ((next: IteratorResult<Uint8Array<ArrayBuffer>>) => void)[] = [];
    const ready: Uint8Array<ArrayBuffer>[] = [];
    const exit = Promise.withResolvers<Awaited<ExecStream['exit']>>();
    const ended = { is: false };
    let connection: Connection | null = null;
    let answerer: ScreenAnswerer | null = null;

    const pushBytes = (bytes: Uint8Array<ArrayBuffer>): void => {
      const next = waiting.shift();

      if (next === undefined) {
        ready.push(bytes);
      } else {
        next({ done: false, value: bytes });
      }
    };

    const stopStream = (): Promise<Awaited<ExecStream['exit']>> => {
      ended.is = true;

      if (connection !== null) {
        desktop.connections.delete(connection);
      }

      for (const next of waiting.splice(0)) {
        next({ done: true, value: undefined });
      }

      exit.resolve({
        code: 0,
        signal: null,
        stderr: { bytes: new Uint8Array(), totalBytes: 0, isCut: false },
      });

      return exit.promise;
    };

    streams.add(stopStream);

    return {
      messages: {
        [Symbol.asyncIterator]: () => ({
          next: () => {
            const bytes = ready.shift();

            if (bytes !== undefined) {
              return Promise.resolve({ done: false, value: bytes });
            }

            return ended.is
              ? Promise.resolve({ done: true, value: undefined })
              : new Promise((resolve) => {
                  waiting.push(resolve);
                });
          },
        }),
      },
      exit: exit.promise,
      stop: stopStream,
      send: async (bytes) => {
        invariant(!ended.is, 'nixie sent to a guest that ended');

        const frame = parseFrame(bytes, toGuestMessage);

        if (frame.kind === 'screen') {
          desktop.typed.push(frame.bytes);

          const answer = answerer?.answer(frame.bytes) ?? null;

          if (answer !== null) {
            connection?.pushScreen(answer);
          }

          return;
        }

        const message = frame.message;

        if (message.kind === 'hello') {
          desktop.hellos.push(message);

          state.firstTab ??= message.firstTab;

          connection = {
            hello: message,
            push: (sent) => {
              pushBytes(encodeMessage(sent));
            },
            pushScreen: (screen) => {
              pushBytes(encodeScreenBytes(screen));
            },
            isWatching: false,
            answers: new Map(),
          };

          desktop.connections.add(connection);

          connection.push({
            kind: 'ready',
            guest: `guest-${String(state.guest)}`,
            isNewDisk: desktop.isNewDisk,
            ...(desktop.isEarlierGuest ? {} : { checksDownloads: true, readsReceipts: true }),
          });

          desktop.isNewDisk = false;

          return;
        }

        const from = connection;

        invariant(from !== null, 'nixie says hello first');

        state.last = from;

        if (message.kind === 'watch' || message.kind === 'unwatch') {
          from.isWatching = message.kind === 'watch';
          answerer = null;
        }

        if (message.kind === 'watch' && desktop.screen !== null) {
          answerer = makeScreenAnswerer(desktop.screen);

          from.pushScreen(answerer.greeting);
        }

        if (message.kind === 'give-up') {
          desktop.gaveUp.push(message.id);
        }

        if (message.kind === 'answer') {
          from.answers.get(message.id)?.(message.answer);
        }

        if (message.kind === 'ask') {
          desktop.asked.push(message.ask);
          void sendReply(from, message.id, message.ask);
        }

        await (message.kind === 'watch' ? desktop.beforeWatch?.() : undefined);
      },
    };
  };

  const sendReply = async (to: Connection, id: number, ask: GuestAsk): Promise<void> => {
    const given = await desktop.reply(ask);

    const reply = given ?? answerAsk(ask);

    to.push({ kind: 'reply', id, reply });
  };

  const streams = new Set<() => Promise<unknown>>();

  const withSpawn = (guest: Guest): Guest => ({
    ...guest,
    spawn: () => Promise.resolve(connect()),
  });

  const desktop: FakeDesktop = {
    fake,
    runtime: {
      ...fake.runtime,
      create: async (...args) => {
        const guest = await fake.runtime.create(...args);

        return withSpawn(guest);
      },
      open: async (...args) => {
        const guest = await fake.runtime.open(...args);

        return guest === null ? null : withSpawn(guest);
      },
    },
    web: new Map(),
    files: new Map(),
    front: null,
    shown: [],
    asked: [],
    hellos: [],
    gaveUp: [],
    typed: [],
    screen: null,
    connections: new Set(),
    tabs: new Map(),
    isNewDisk: true,
    isEarlierGuest: false,
    reply: () => null,
    question: (question) => {
      const to = state.last;

      invariant(to !== null, 'nobody asked the guest for anything yet');

      const id = state.nextQuestion;

      state.nextQuestion += 1;

      return new Promise((resolve) => {
        to.answers.set(id, resolve);
        to.push({ kind: 'question', id, question });
      });
    },
    say: (message) => {
      state.last?.push(message);
    },
    end: () => {
      state.guest += 1;
      state.firstTab = null;

      desktop.tabs.clear();

      for (const stopStream of streams) {
        void stopStream();
      }

      streams.clear();
    },
    pushScreen: (bytes) => {
      for (const connection of desktop.connections) {
        if (connection.isWatching) {
          connection.pushScreen(bytes);
        }
      }
    },
    readPage: (name) => {
      const tab = desktop.tabs.get(name);

      invariant(tab !== undefined, () => `the guest has no tab ${name}`);

      return buildPage(tab, false);
    },
  };

  return desktop;
}

// The control with what was typed into it since the page came.
function withTyped(control: PageControl, tab: FakeTab): PageControl {
  return { ...control, value: tab.values.get(control.control) ?? control.value };
}

function buildFront(tab: FakeTab): Front {
  return {
    kind: 'browser',
    tab: tab.tab,
    page: tab.page,
    address: tab.address,
    title: 'A page',
  };
}

function stop(
  reason: Extract<GuestReply, { kind: 'stopped' }>['reason'],
  tab?: FakeTab,
): GuestReply {
  return {
    kind: 'stopped',
    reason,
    mayHaveActed: false,
    front: tab === undefined ? null : buildFront(tab),
  };
}

function goTo(tab: FakeTab, address: string): void {
  tab.address = address;
  tab.page += 1;

  tab.values.clear();
}
