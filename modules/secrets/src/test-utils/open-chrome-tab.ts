import { onTestFinished } from 'bun:test';
import { match } from 'ts-pattern';
import { z } from 'zod';
import type { FillPage, FillReport, FoundControl, OpenedFill } from '../use/types.ts';
import { createTabSession } from './create-tab-session.ts';
import type { TabSession } from './create-tab-session.ts';

// The pages of a made-up web, by address. A control has its name in data-control.
type Web = Readonly<Record<string, string>>;

interface FrameNode {
  readonly backendNodeId: number;
  readonly attributes?: readonly string[] | undefined;
  readonly nodeName: string;
  readonly frameId?: string | undefined;
  readonly documentURL?: string | undefined;
  readonly children?: readonly FrameNode[] | undefined;
  readonly contentDocument?: FrameNode | undefined;
}

interface PlacedNode extends FoundControl {
  readonly session: TabSession;
  readonly nodeID: number;

  // of the document that holds it, so a page that loaded again is another place
  readonly documentID: number;
}

type FillStop = Extract<FillReport, { kind: 'stopped' }>['at'];

const NODE: z.ZodType<FrameNode> = z.object({
  backendNodeId: z.number(),
  nodeName: z.string(),
  frameId: z.string().optional(),
  attributes: z.array(z.string()).optional(),
  documentURL: z.string().optional(),
  get children() {
    return z.array(NODE).optional();
  },
  get contentDocument() {
    return NODE.optional();
  },
});

const ATTACHED = z.object({
  sessionId: z.string(),
  targetInfo: z.object({ targetId: z.string() }),
});

const RECEIVED = z.object({ sessionId: z.string(), message: z.string() });

const EVENTS = [
  'Fetch.requestPaused',
  'Target.attachedToTarget',
  'Target.receivedMessageFromTarget',
  'Page.frameNavigated',
] as const;

// Types over what the field holds, as a person who selects it all does.
const TYPE_SOURCE =
  'function (value) { this.focus(); this.select(); document.execCommand("insertText", false, value); return this.value; }';

const DOCUMENT = z.object({ root: NODE });
const PAUSED = z.object({ requestId: z.string(), request: z.object({ url: z.string() }) });
const NAVIGATED = z.object({ frame: z.object({ parentId: z.string().optional() }) });

// Opens a real Chrome tab on a made-up web, whose every request it answers itself, and drives a fill
// in it as a browser adapter does: it reads where each control sits, checks that again as it types,
// and tells when the tab leaves the page.
export async function openChromeTab(web: Web) {
  const view = new Bun.WebView({ backend: 'chrome' });

  onTestFinished(() => {
    view.close();
  });

  const page = { left: Promise.withResolvers<undefined>() };
  const line: { last: Promise<unknown> } = { last: Promise.resolve() };

  // The tab takes one command at a time, so each waits for the one before it.
  const root = createTabSession((method, params) => {
    const before = line.last;

    const run = async () => {
      await Promise.allSettled([before]);

      return view.cdp(method, params);
    };

    const next = run();

    line.last = next;

    return next;
  });

  // Chrome runs a frame of another site as a target of its own, by its frame's ID.
  const frames = new Map<string, TabSession>();

  const handleEvent = (session: TabSession, method: string, data: unknown): void => {
    match(method)
      .with('Fetch.requestPaused', () => {
        const paused = PAUSED.parse(data);
        const html = web[paused.request.url];

        void session.run('Fetch.fulfillRequest', {
          requestId: paused.requestId,
          responseCode: html === undefined ? 404 : 200,
          responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }],
          body: Buffer.from(html ?? '').toString('base64'),
        });
      })
      .with('Target.attachedToTarget', () => {
        const attached = ATTACHED.parse(data);

        const child = createTabSession((name, params) =>
          session.runInside(attached.sessionId, name, params),
        );

        session.noteInside(attached.sessionId, (name, params) => {
          handleEvent(child, name, params);
        });

        frames.set(attached.targetInfo.targetId, child);
        void prepareSession(child);
      })
      .with('Target.receivedMessageFromTarget', () => {
        const received = RECEIVED.parse(data);

        session.receive(received.sessionId, received.message);
      })
      .with('Page.frameNavigated', () => {
        if (session === root && NAVIGATED.parse(data).frame.parentId === undefined) {
          page.left.resolve(undefined);

          page.left = Promise.withResolvers<undefined>();
        }
      })
      .otherwise(() => {});
  };

  await view.navigate('about:blank');

  for (const method of EVENTS) {
    view.addEventListener(method, (event: MessageEvent) => {
      handleEvent(root, method, event.data);
    });
  }

  await root.run('Page.enable');

  await prepareSession(root);

  const readControls = async (
    session: TabSession = root,
    depth = 0,
  ): Promise<readonly PlacedNode[]> => {
    const read = await session.run('DOM.getDocument', { depth: -1, pierce: true });

    const listed = listPlaced(DOCUMENT.parse(read).root, session, depth, null);
    const inside: PlacedNode[] = [];

    for (const frame of listed.frames) {
      const child = frames.get(frame.frameID);

      if (child !== undefined) {
        const placed = await readControls(child, frame.depth);

        inside.push(...placed);
      }
    }

    return [...listed.placed, ...inside];
  };

  const readOrigin = async (): Promise<string> => {
    const origin = await view.evaluate('location.origin');

    return String(origin);
  };

  const readText = async (): Promise<string> => {
    const text = await view.evaluate('document.body.innerText');

    return String(text);
  };

  const fillPage: FillPage = async (fill) => {
    const readStop = async (hasFilled: boolean, at: FillStop): Promise<FillReport> => ({
      kind: 'stopped',
      hasFilled,
      at,
      page: { text: await readText() },
    });

    const found = await readControls();
    const unmet = await readUnmet(found, fill);

    if (unmet !== null) {
      return readStop(false, unmet);
    }

    const opening = await fill.open({
      origin: await readOrigin(),
      controls: found
        .filter((node) => fill.fields.includes(node.control))
        .map((node) => ({ control: node.control, origin: node.origin, depth: node.depth })),
      left: page.left.promise,

      // It never looks for a field that the page emptied, so a value counts as there until the tab leaves.
      secretGone: page.left.promise,
    });

    if (opening.kind === 'stopped') {
      return readStop(false, opening.at);
    }

    let hasFilled = false;

    for (const entry of [...fill.values, ...opening.values]) {
      const before = findPlaced(found, entry.control);

      const controls = await readControls();

      const now = findPlaced(controls, entry.control);

      fill.signal.throwIfAborted();

      if (now === undefined || !isSamePlace(now, before)) {
        return readStop(hasFilled, { kind: 'changed', control: entry.control });
      }

      hasFilled = true;

      const typed = await callOn(now, TYPE_SOURCE, { value: entry.value, signal: fill.signal });

      if (typed !== entry.value) {
        return readStop(hasFilled, { kind: 'control', control: entry.control });
      }
    }

    const shown = await readControls();
    const late = await readUnmet(shown, fill);

    // Read again after the texts, so nothing is waited for between this check and the click.
    const last = await readControls();

    const submit = findPlaced(last, fill.submit);

    if (late !== null || submit === undefined) {
      return readStop(hasFilled, late ?? { kind: 'submit', control: fill.submit });
    }

    const used = [...fill.values.map((entry) => entry.control), ...fill.fields, fill.submit];

    const changed = used.find((control) => {
      const now = findPlaced(last, control);

      return now === undefined || !isSamePlace(now, findPlaced(found, control));
    });

    if (changed !== undefined) {
      return readStop(hasFilled, { kind: 'changed', control: changed });
    }

    fill.signal.throwIfAborted();

    await callOn(submit, 'function () { this.click(); return ""; }', { signal: fill.signal });

    return { kind: 'filled', hasFilled: true, page: { text: await readText() } };
  };

  return {
    fillPage,
    goTo: (url: string) => view.navigate(url),

    // What each control holds, in the top page and in every frame.
    readValues: async (): Promise<Readonly<Record<string, string>>> => {
      const placed = await readControls();

      const values: Record<string, string> = {};

      for (const node of placed) {
        values[node.control] = await callOn(
          node,
          'function () { return this.value ?? this.textContent; }',
        );
      }

      return values;
    },
  };
}

// Holds each target until its requests are ours to answer.
async function prepareSession(session: TabSession): Promise<void> {
  await session.run('Fetch.enable', { patterns: [{ urlPattern: '*' }] });

  await session.run('Target.setAutoAttach', {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: false,
  });

  await session.run('Runtime.runIfWaitingForDebugger');
}

interface ListedNodes {
  readonly placed: readonly PlacedNode[];

  // the frames that run as targets of their own
  readonly frames: readonly { readonly frameID: string; readonly depth: number }[];
}

function listPlaced(
  node: FrameNode,
  session: TabSession,
  depth: number,
  above: FrameNode | null,
): ListedNodes {
  const holder = node.documentURL === undefined ? above : node;
  const at = node.attributes?.indexOf('data-control') ?? -1;
  const control = at === -1 ? undefined : node.attributes?.[at + 1];

  const below = [
    ...(node.children ?? []).map((child) => listPlaced(child, session, depth, holder)),
    ...(node.contentDocument === undefined
      ? []
      : [listPlaced(node.contentDocument, session, depth + 1, holder)]),
  ];

  const placed =
    control === undefined || holder === null
      ? []
      : [
          {
            control,
            origin: new URL(holder.documentURL ?? '').origin,
            depth,
            session,
            nodeID: node.backendNodeId,
            documentID: holder.backendNodeId,
          },
        ];

  const frames =
    node.nodeName === 'IFRAME' && node.contentDocument === undefined && node.frameId !== undefined
      ? [{ frameID: node.frameId, depth: depth + 1 }]
      : [];

  return {
    placed: [...placed, ...below.flatMap((entry) => entry.placed)],
    frames: [...frames, ...below.flatMap((entry) => entry.frames)],
  };
}

// The first control that is missing, or that shows another text than the fill expects.
async function readUnmet(
  placed: readonly PlacedNode[],
  fill: OpenedFill,
): Promise<FillStop | null> {
  const wanted = [...fill.values.map((entry) => entry.control), ...fill.fields];
  const absent = wanted.find((control) => findPlaced(placed, control) === undefined);

  if (absent !== undefined) {
    return { kind: 'control', control: absent };
  }

  for (const entry of fill.expect) {
    const node = findPlaced(placed, entry.control);

    const shown =
      node === undefined ? null : await callOn(node, 'function () { return this.textContent; }');

    if (shown !== entry.text) {
      return { kind: 'expect', control: entry.control };
    }
  }

  return findPlaced(placed, fill.submit) === undefined
    ? { kind: 'submit', control: fill.submit }
    : null;
}

function findPlaced(placed: readonly PlacedNode[], control: string): PlacedNode | undefined {
  return placed.find((node) => node.control === control);
}

const RESOLVED = z.object({ object: z.object({ objectId: z.string() }) });
const RETURNED = z.object({ result: z.object({ value: z.string().optional() }) });

// Runs a function on the node, and gives the text that it returns.
async function callOn(
  node: PlacedNode,
  source: string,
  given: { readonly value?: string; readonly signal?: AbortSignal } = {},
): Promise<string> {
  const resolved = await node.session.run('DOM.resolveNode', { backendNodeId: node.nodeID });

  given.signal?.throwIfAborted();

  const returned = await node.session.run('Runtime.callFunctionOn', {
    objectId: RESOLVED.parse(resolved).object.objectId,
    functionDeclaration: source,
    arguments: [{ value: given.value ?? '' }],
    returnByValue: true,
  });

  return RETURNED.parse(returned).result.value ?? '';
}

function isSamePlace(now: PlacedNode, before: PlacedNode | undefined): boolean {
  return (
    before !== undefined &&
    now.session === before.session &&
    now.nodeID === before.nodeID &&
    now.documentID === before.documentID &&
    now.origin === before.origin &&
    now.depth === before.depth
  );
}
