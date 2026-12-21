import { waitFor } from '@zgeoff/testing';

export interface PolicyBlock {
  readonly directive: string;
  readonly url: string;
}

// What Chrome reports for every frame in a view, such as a script a sandbox blocked or a request a
// content policy blocked. A frame in another process reports to its own target, which the view's
// session reaches only by attaching to it.
export interface FrameLog {
  readonly texts: readonly string[];

  readonly policyBlocks: readonly PolicyBlock[];

  // Clicks at (x, y) in the first frame's own coordinates, once that frame has painted.
  writeClick: (x: number, y: number) => Promise<void>;
}

const EVENT_METHODS = [
  'Audits.issueAdded',
  'Log.entryAdded',
  'Target.attachedToTarget',
  'Target.receivedMessageFromTarget',
] as const;

const AUTO_ATTACH = { autoAttach: true, waitForDebuggerOnStart: false, flatten: false };

interface PendingReply {
  readonly resolve: (result: unknown) => void;
  readonly reject: (error: Error) => void;
}

export async function createFrameLog(view: Bun.WebView): Promise<FrameLog> {
  const texts: string[] = [];
  const policyBlocks: PolicyBlock[] = [];
  const framePaths: (readonly string[])[] = [];

  // The documents in each frame's process, by the frame's session path, as script contexts.
  const contextIDs = new Map<string, number[]>();
  const pendingReplies = new Map<number, PendingReply>();

  // A view takes one cdp call at a time, so each call waits for the one before it.
  let queue: Promise<unknown> = Promise.resolve();
  let nextMessageID = 1;

  const sendToView = (method: string, params: Record<string, unknown>) => {
    const sent = runAfter(queue, () => view.cdp(method, params));

    queue = resolveSettled(sent);

    return sent;
  };

  // Resolves with the frame's own answer, which arrives as an event after the view's call returns.
  const sendToFrame = async (sessionPath: readonly string[], method: string, params: object) => {
    const messageID = nextMessageID++;
    const reply = Promise.withResolvers<unknown>();

    pendingReplies.set(messageID, reply);

    let message = JSON.stringify({ id: messageID, method, params });

    for (const sessionID of sessionPath.slice(1).toReversed()) {
      message = JSON.stringify({
        id: nextMessageID++,
        method: 'Target.sendMessageToTarget',
        params: { sessionId: sessionID, message },
      });
    }

    await sendToView('Target.sendMessageToTarget', { sessionId: sessionPath[0], message });

    return reply.promise;
  };

  const handleEvent = (sessionPath: readonly string[], method: unknown, params: unknown) => {
    if (method === 'Log.entryAdded' && isLogEntryParams(params)) {
      texts.push(params.entry.text);
    }

    if (method === 'Audits.issueAdded' && isPolicyIssueParams(params)) {
      const details = params.issue.details.contentSecurityPolicyIssueDetails;

      policyBlocks.push({ directive: details.violatedDirective, url: details.blockedURL });
    }

    if (method === 'Runtime.executionContextCreated' && isDefaultContextParams(params)) {
      const key = sessionPath.join('/');

      contextIDs.set(key, [...(contextIDs.get(key) ?? []), params.context.id]);
    }

    if (method === 'Target.attachedToTarget' && isSessionParams(params)) {
      const framePath = [...sessionPath, params.sessionId];

      framePaths.push(framePath);

      // Log.enable and Audits.enable also send what the frame reported before them. A frame can
      // close before a call lands, and Chrome then refuses the call.
      void resolveSettled(sendToFrame(framePath, 'Log.enable', {}));
      void resolveSettled(sendToFrame(framePath, 'Audits.enable', {}));
      void resolveSettled(sendToFrame(framePath, 'Runtime.enable', {}));
      void resolveSettled(sendToFrame(framePath, 'Target.setAutoAttach', AUTO_ATTACH));
    }

    if (method === 'Target.receivedMessageFromTarget' && isTargetMessageParams(params)) {
      readFrameMessage([...sessionPath, params.sessionId], JSON.parse(params.message));
    }
  };

  const readFrameMessage = (sessionPath: readonly string[], message: unknown) => {
    if (typeof message !== 'object' || message === null) {
      return;
    }

    if ('method' in message) {
      const messageParams = 'params' in message ? message.params : null;

      handleEvent(sessionPath, message.method, messageParams);
    }

    if ('id' in message && typeof message.id === 'number') {
      const reply = pendingReplies.get(message.id);

      pendingReplies.delete(message.id);

      if ('error' in message) {
        reply?.reject(new Error(JSON.stringify(message.error)));
      } else if ('result' in message) {
        reply?.resolve(message.result);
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
  await sendToView('Audits.enable', {});
  await sendToView('Target.setAutoAttach', AUTO_ATTACH);

  return {
    get texts() {
      return [...texts];
    },
    get policyBlocks() {
      return [...policyBlocks];
    },

    // A click through the view's own input can miss a frame in another process: 1 in 30 after two
    // animation frames of the top page. A click sent to the frame's own target before the frame
    // first paints is dropped: 9 in 100 with no wait, and none in 100 after the paint.
    writeClick: async (x, y) => {
      const [framePath] = framePaths;

      if (framePath === undefined) {
        throw new Error('the view has no frame in another process to click in');
      }

      // Any document of the frame's process may be the one that paints.
      await waitFor(
        async () => {
          const results = await Promise.all(
            (contextIDs.get(framePath.join('/')) ?? []).map((contextID) =>
              resolveSettledValue(
                sendToFrame(framePath, 'Runtime.evaluate', {
                  expression: "performance.getEntriesByType('paint').length > 0",
                  contextId: contextID,
                  returnByValue: true,
                }),
              ),
            ),
          );

          if (!results.some((result) => isTrueEvaluation(result))) {
            throw new Error('the frame has not painted yet');
          }
        },
        { label: 'the frame has painted' },
      );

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

function isPolicyIssueParams(params: unknown): params is {
  issue: {
    details: {
      contentSecurityPolicyIssueDetails: { violatedDirective: string; blockedURL: string };
    };
  };
} {
  if (typeof params !== 'object' || params === null || !('issue' in params)) {
    return false;
  }

  const issue = params.issue;

  if (typeof issue !== 'object' || issue === null || !('details' in issue)) {
    return false;
  }

  const details = issue.details;

  if (
    typeof details !== 'object' ||
    details === null ||
    !('contentSecurityPolicyIssueDetails' in details)
  ) {
    return false;
  }

  const policy = details.contentSecurityPolicyIssueDetails;

  return (
    typeof policy === 'object' &&
    policy !== null &&
    'violatedDirective' in policy &&
    typeof policy.violatedDirective === 'string' &&
    'blockedURL' in policy &&
    typeof policy.blockedURL === 'string'
  );
}

function isDefaultContextParams(
  params: unknown,
): params is { context: { id: number; auxData: { isDefault: true } } } {
  return (
    typeof params === 'object' &&
    params !== null &&
    'context' in params &&
    typeof params.context === 'object' &&
    params.context !== null &&
    'id' in params.context &&
    typeof params.context.id === 'number' &&
    'auxData' in params.context &&
    typeof params.context.auxData === 'object' &&
    params.context.auxData !== null &&
    'isDefault' in params.context.auxData &&
    params.context.auxData.isDefault === true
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

// A document that closed refuses the call, which counts as no answer.
async function resolveSettledValue(promise: Promise<unknown>): Promise<unknown> {
  try {
    return await promise;
  } catch {
    return null;
  }
}

function isTrueEvaluation(result: unknown): boolean {
  return (
    typeof result === 'object' &&
    result !== null &&
    'result' in result &&
    typeof result.result === 'object' &&
    result.result !== null &&
    'value' in result.result &&
    result.result.value === true
  );
}
