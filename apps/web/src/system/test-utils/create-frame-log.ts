// The console messages of every frame in a view, such as Chrome's note that a content policy or a
// sandbox blocked a request. A frame that Chrome runs in another process reports to its own target,
// which the view's session reaches only by attaching to it.
export interface FrameLog {
  readonly texts: readonly string[];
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

    // A frame can close before its call lands, and Chrome then refuses the call.
    void resolveSettled(
      sendToView('Target.sendMessageToTarget', { sessionId: sessionPath[0], message }),
    );
  };

  const handleEvent = (sessionPath: readonly string[], method: unknown, params: unknown) => {
    if (method === 'Log.entryAdded' && isLogEntryParams(params)) {
      texts.push(params.entry.text);
    }

    if (method === 'Target.attachedToTarget' && isSessionParams(params)) {
      const framePath = [...sessionPath, params.sessionId];

      // Log.enable also sends the messages the frame logged before it.
      sendToFrame(framePath, 'Log.enable', {});
      sendToFrame(framePath, 'Target.setAutoAttach', AUTO_ATTACH);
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
