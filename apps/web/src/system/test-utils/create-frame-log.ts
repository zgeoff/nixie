// What Chrome logs for every frame in a view, such as its note that a content policy or a sandbox
// blocked a request, and a way to click inside the first frame. A frame that Chrome runs in another
// process reports to its own target, which the view's session reaches only by attaching to it.
export interface FrameLog {
  readonly texts: readonly string[];

  // Clicks at (x, y) in the first frame's own coordinates.
  writeClick: (x: number, y: number) => Promise<void>;
}

const EVENT_METHODS = [
  'Log.entryAdded',
  'Target.attachedToTarget',
  'Target.receivedMessageFromTarget',
] as const;

const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: false, flatten: false };

export async function createFrameLog(view: Bun.WebView): Promise<FrameLog> {
  const texts: string[] = [];

  // A view takes one cdp call at a time, so each call waits for the one before it.
  let queue: Promise<unknown> = Promise.resolve();
  let nextMessageID = 1;

  const sendToView = (method: string, params: Record<string, unknown>) => {
    const sent = runAfter(queue, () => view.cdp(method, params));

    queue = resolveSettled(sent);

    return sent;
  };

  const sendToFrame = (sessionPath: readonly string[], method: string, params: object) => {
    let message = JSON.stringify({ id: nextMessageID++, method, params });

    for (const sessionID of sessionPath.slice(1).toReversed()) {
      message = JSON.stringify({
        id: nextMessageID++,
        method: 'Target.sendMessageToTarget',
        params: { sessionId: sessionID, message },
      });
    }

    return sendToView('Target.sendMessageToTarget', { sessionId: sessionPath[0], message });
  };

  const framePaths: (readonly string[])[] = [];

  const handleEvent = (sessionPath: readonly string[], method: unknown, params: unknown) => {
    if (method === 'Log.entryAdded' && isLogEntryParams(params)) {
      texts.push(params.entry.text);
    }

    if (method === 'Target.attachedToTarget' && isSessionParams(params)) {
      const framePath = [...sessionPath, params.sessionId];

      framePaths.push(framePath);

      // Log.enable also sends the messages the frame logged before it. A frame can close before a
      // call lands, and Chrome then refuses the call.
      void resolveSettled(sendToFrame(framePath, 'Log.enable', {}));
      void resolveSettled(sendToFrame(framePath, 'Target.setAutoAttach', AUTO_ATTACH));
    }

    if (method === 'Target.receivedMessageFromTarget' && isTargetMessageParams(params)) {
      const message: unknown = JSON.parse(params.message);

      if (typeof message === 'object' && message !== null && 'method' in message) {
        const messageParams = 'params' in message ? message.params : null;

        handleEvent([...sessionPath, params.sessionId], message.method, messageParams);
      }
    }
  };

  for (const method of EVENT_METHODS) {
    view.addEventListener(method, (event: Event) => {
      if (event instanceof MessageEvent) {
        handleEvent([], method, event.data);
      }
    });
  }

  await sendToView('Log.enable', {});
  await sendToView('Target.setAutoAttach', AUTO_ATTACH);

  return {
    get texts() {
      return [...texts];
    },

    // A click through the view's own input can miss a frame in another process that Chrome hasn't
    // wired for input yet: 1 in 30 after two animation frames, 17 in 30 with no wait. A click sent
    // to the frame's own target reaches it once it has loaded.
    writeClick: async (x, y) => {
      const [framePath] = framePaths;

      if (framePath === undefined) {
        throw new Error('the view has no frame in another process to click in');
      }

      for (const type of ['mousePressed', 'mouseReleased']) {
        await sendToFrame(framePath, 'Input.dispatchMouseEvent', {
          type,
          x,
          y,
          button: 'left',
          clickCount: 1,
        });
      }
    },
  };
}

async function runAfter<T>(previous: Promise<unknown>, call: () => Promise<T>): Promise<T> {
  await previous;

  return call();
}

async function resolveSettled(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch {
    // The caller already sees the refusal, or ignores it on purpose.
  }
}

function isLogEntryParams(params: unknown): params is { entry: { text: string } } {
  return (
    typeof params === 'object' &&
    params !== null &&
    'entry' in params &&
    typeof params.entry === 'object' &&
    params.entry !== null &&
    'text' in params.entry &&
    typeof params.entry.text === 'string'
  );
}

function isSessionParams(params: unknown): params is { sessionId: string } {
  return (
    typeof params === 'object' &&
    params !== null &&
    'sessionId' in params &&
    typeof params.sessionId === 'string'
  );
}

function isTargetMessageParams(params: unknown): params is { sessionId: string; message: string } {
  return isSessionParams(params) && 'message' in params && typeof params.message === 'string';
}
