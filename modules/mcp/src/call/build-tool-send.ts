import type { Files } from '@heynixie/files';
import { SendRefusedError, done } from '@heynixie/kernel';
import type { AttemptContext, FeatureNetwork, JsonObject, ProbeResult } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { withLimit } from '../limit/with-limit.ts';
import { callIntentSchema } from '../schema/call-intent-schema.ts';
import { buildServerLine } from '../servers/build-server-line.ts';
import { buildInputFields } from '../tools/build-input-fields.ts';
import { buildToolVersion } from '../tools/build-tool-version.ts';
import { toInputSchema } from '../tools/to-input-schema.ts';
import { toOutputSchema } from '../tools/to-output-schema.ts';
import type { ConnectedServer, OfferedTool, ToolVersion } from '../types.ts';
import { UnusableAnswerError } from '../unusable-answer-error.ts';
import { callTool } from '../wire/call-tool.ts';
import { addLeftOutLine } from './add-left-out-line.ts';
import type { Picture } from './build-reply.ts';
import { CallAskError } from './call-ask-error.ts';
import { pickCallStep } from './pick-call-step.ts';
import { pickCheckResult } from './pick-check-result.ts';
import type { PictureType } from './pick-picture-type.ts';
import type {
  CallIntent,
  CallParts,
  DoneReply,
  SentReply,
  ServerScope,
  ToolSend,
} from './types.ts';

const CALL_LIMIT_MS = 60_000;

// A later answer comes to the caller as a late result.
const CALLER_WAIT_MS = 10_000;

// How long a server is taken to know a key again.
const KEY_KEPT_MS = 24 * 60 * 60_000;

// Sends each call of one tool. A lost call goes again only when the user's correction says how that is
// safe, because nobody else can tell whether a server does the same thing twice.
export function buildToolSend(
  server: ConnectedServer,
  tool: OfferedTool,
  parts: CallParts,
): ToolSend {
  const check = tool.correction?.check ?? null;
  const repeatKey = tool.correction?.repeatKey ?? null;

  return {
    intent: callIntentSchema,
    retry: repeatKey === null ? { kind: 'never' } : { kind: 'with-key', windowMs: KEY_KEPT_MS },
    waitMs: CALLER_WAIT_MS,

    // The kernel's own limit starts again with each byte, so the attempt keeps one over the whole call,
    // which ends first.
    timeLimitMs: CALL_LIMIT_MS + 5000,
    attempt: (intent, context) => {
      // The user says that the call did its work, so it never goes again.
      if (context.given !== null && parts.findAsk(intent.actionID)?.kind === 'answered') {
        return Promise.resolve(null);
      }

      return withAskKept(parts, { server, intent, context }, (signal) =>
        sendAllowedCall(parts, { server, tool, intent, context, signal }),
      );
    },
    ...(check === null
      ? {}
      : {
          probe: (intent, context) =>
            withCallLimit(parts, context.signal, (signal) =>
              probeCall(parts, {
                server,
                tool: tool.name,
                check,
                intent,
                network: context.network,
                signal,
              }),
            ),
        }),
    record: async (tx, intent, outcome) => {
      const actionID = intent.actionID;

      if (parts.findAsk(actionID) !== null) {
        await parts.writeAsk(tx.wired, { serverID: server.id, actionID, ask: null });
      }

      const sent = outcome.kind === 'done' ? outcome.sent : null;

      return sent === null ? undefined : writeReply(parts.files, tx.wired, actionID, sent);
    },
  };
}

interface AskingCall {
  readonly server: ConnectedServer;
  readonly intent: CallIntent;
  readonly context: AttemptContext<ServerScope>;
}

// Runs an attempt within the limit of a call, and keeps what it asks the user before the card shows.
async function withAskKept<T>(
  parts: Pick<CallParts, 'clock' | 'writeAsk'>,
  call: AskingCall,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const context = call.context;

  try {
    return await withCallLimit(parts, context.signal, work);
  } catch (error) {
    if (error instanceof CallAskError) {
      await context.write((tx) =>
        parts.writeAsk(tx.wired, {
          serverID: call.server.id,
          actionID: call.intent.actionID,
          ask: error.ask,
        }),
      );
    }

    throw error;
  }
}

function withCallLimit<T>(
  parts: Pick<CallParts, 'clock'>,
  signal: AbortSignal,
  work: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  return withLimit(
    {
      clock: parts.clock,
      limitMs: CALL_LIMIT_MS,
      signal,
      reason: 'the server took more than 60 seconds to answer',
    },
    work,
  );
}

interface Callable {
  readonly server: ConnectedServer;
  readonly tool: OfferedTool;
}

interface CallAttempt extends Callable {
  readonly intent: CallIntent;
  readonly context: AttemptContext<ServerScope>;
  readonly signal: AbortSignal;
}

// Sends the call to the tool as it stands, once the user or their rules let it go there.
async function sendAllowedCall(parts: CallParts, asked: CallAttempt): Promise<SentReply> {
  const context = asked.context;

  const current = await readCallable(parts, asked);

  try {
    const reply = await sendCall(parts, {
      ...current,
      input: buildSentInput(current.tool, asked.intent.input, context.key),
      network: context.network,
      signal: asked.signal,

      // The tool can change while a handshake is under way, even back to one that was allowed before.
      // The answer is read by the form of the tool that the call began with.
      checkAgain: () => {
        if (toVersion(resolveCallable(parts, asked)) !== toVersion(current)) {
          throw buildUnsentError(
            `${asked.server.name}.${asked.tool.name} changed as the call was leaving`,
          );
        }
      },
    });

    return await stageReply(parts.files, asked.tool.name, reply, context);
  } catch (error) {
    throw error instanceof UnusableAnswerError ? toAnsweredError(error, current, asked) : error;
  }
}

// The tool as it stands, once a call may go to it. The server is listed first when no listing worked since
// nixie started, so no call goes to a tool that changed while nixie was off.
async function readCallable(parts: CallParts, asked: CallAttempt): Promise<Callable> {
  const isListed = await parts.waitForListing(asked.server.id, asked.signal);

  if (!isListed) {
    throw buildUnsentError(`${asked.server.name} took too long to list its tools`);
  }

  return resolveCallable(parts, asked);
}

function buildUnsentError(reason: string): SendRefusedError {
  return new SendRefusedError(reason, { changed: 'nothing' });
}

// It throws when the call may not leave, and nothing left by then.
function resolveCallable(parts: CallParts, asked: CallAttempt): Callable {
  const intent = asked.intent;
  const server = asked.server;
  const trouble = parts.findTrouble(server.id);

  if (trouble !== null) {
    const reason =
      trouble.why === 'needs-sign-in'
        ? `you need to sign in to ${server.name} first`
        : `nixie can't reach ${server.name} now`;

    throw buildUnsentError(reason);
  }

  const found = findCallable(parts, server.id, asked.tool.name);
  const current = found === null ? null : toVersion(found);

  const step = pickCallStep({
    tool: `${server.name}.${asked.tool.name}`,
    made: intent.version,
    changed: intent.changed,

    // An attempt that was cut off can have kept what it never came to ask.
    approved: asked.context.given === null ? null : findToldVersion(parts, intent),
    current,
    isFitting:
      found !== null &&
      toInputSchema(found.tool.inputSchema)?.safeParse(intent.input).success === true,
  });

  if (step.kind === 'refuse') {
    throw buildUnsentError(step.reason);
  }

  invariant(
    found !== null && current !== null,
    'only a tool that is there is called or asked about',
  );

  if (step.kind === 'ask') {
    throw new CallAskError(step.sentence, {
      ask: { kind: 'changed', version: current },

      // An attempt that was lost before this one may have arrived.
      changed: asked.context.attempt > 1 && asked.context.given === null ? 'unknown' : 'nothing',
      fields: [
        { label: 'What it says it does now', value: found.tool.description },
        { label: 'What it may do now', value: toEffectText(found.tool) },
        ...buildInputFields(intent.input),
      ],
    });
  }

  return found;
}

function findCallable(parts: CallParts, serverID: string, name: string): Callable | null {
  const server = parts.findServer(serverID);

  const tool =
    server === null ? undefined : parts.pickOffer(server).tools.find((one) => one.name === name);

  return server === null || tool === undefined ? null : { server, tool };
}

function toVersion(callable: Callable): ToolVersion {
  return buildToolVersion(callable.server, callable.tool);
}

// The changed tool that the call last asked the user about, or null.
function findToldVersion(
  parts: Pick<CallParts, 'findAsk'>,
  intent: CallIntent,
): ToolVersion | null {
  const ask = parts.findAsk(intent.actionID);

  return ask?.kind === 'changed' ? ask.version : null;
}

// A changed hint shows nowhere else on the question.
function toEffectText(tool: Pick<OfferedTool, 'isReadOnly' | 'isUndoable'>): string {
  if (tool.isReadOnly) {
    return 'Only read';
  }

  return tool.isUndoable ? 'Change things' : "Change things, and that can't be undone";
}

interface OutgoingCall extends Callable {
  readonly input: JsonObject;
  readonly network: FeatureNetwork;
  readonly signal: AbortSignal;

  // Throws when the call may leave no more. It runs last before the call leaves.
  readonly checkAgain: () => void;
}

function sendCall(parts: CallParts, call: OutgoingCall): Promise<DoneReply> {
  const server = call.server;
  const tool = call.tool;

  return callTool(buildServerLine(server, call.network, parts.signIns), {
    tool: tool.name,
    input: call.input,
    protocol: server.listing?.protocol ?? 'current',
    data: tool.outputSchema === null ? null : toOutputSchema(tool.outputSchema),
    textChars: parts.textChars,
    signal: call.signal,
    checkAgain: call.checkAgain,
  });
}

function buildSentInput(tool: OfferedTool, input: JsonObject, key: string): JsonObject {
  const repeatKey = tool.correction?.repeatKey ?? null;

  return repeatKey === null ? input : { ...input, [repeatKey]: key };
}

async function stageReply(
  files: Pick<Files, 'stage'>,
  toolName: string,
  reply: DoneReply,
  context: AttemptContext<ServerScope>,
): Promise<SentReply> {
  const staged: string[] = [];

  for (const [index, picture] of reply.pictures.entries()) {
    const name = buildPictureName(toolName, index, picture);

    // The tool has done its work by now, so a picture that nixie can't store costs only itself.
    const one = await toSettledResult(
      files.stage({ name, mediaType: picture.mediaType, bytes: picture.bytes }, context),
    );

    if (one.status === 'fulfilled') {
      staged.push(one.value.staged);
    }
  }

  const lost = reply.pictures.length - staged.length;

  return {
    text: addLeftOutLine(reply.text, reply.leftOut + lost),
    ...(reply.data === undefined ? {} : { data: reply.data }),
    staged,
  };
}

const EXTENSIONS: Readonly<Record<PictureType, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

function buildPictureName(toolName: string, index: number, picture: Picture): string {
  return `${toolName}-${index + 1}.${EXTENSIONS[picture.mediaType]}`;
}

// How often a call with a repeat key goes to a tool whose answers nixie can't use, before it asks the user.
const MAX_UNUSABLE_ANSWERS = 3;

// What becomes of a call that the server answered with something that nixie can't use. A read fails, and
// whoever asked can read again. A change is settled by the user's correction, or else by the user.
function toAnsweredError(error: UnusableAnswerError, current: Callable, asked: CallAttempt): Error {
  const correction = current.tool.correction;
  const words = `${current.server.name}.${current.tool.name} ${error.fault}`;

  if (current.tool.isReadOnly) {
    return new SendRefusedError(words, { changed: 'unknown' });
  }

  const isRepeatable = (correction?.repeatKey ?? null) !== null;
  const hasTriesLeft = isRepeatable && asked.context.attempt < MAX_UNUSABLE_ANSWERS;

  if ((correction?.check ?? null) !== null || hasTriesLeft) {
    return error;
  }

  return new CallAskError(`${words}. Did it happen?`, {
    changed: 'unknown',
    ask: { kind: 'answered' },
    fields: [
      { label: 'If it happened', value: 'Answer, and nixie counts it as done.' },
      { label: 'If not', value: 'Reject. nixie never sends it again by itself.' },
      ...buildInputFields(asked.intent.input),
    ],
  });
}

interface AskedCheck {
  readonly server: ConnectedServer;

  // The tool that was called, and the full name of the one that tells whether the call arrived.
  readonly tool: string;
  readonly check: string;
  readonly intent: CallIntent;
  readonly network: FeatureNetwork;
  readonly signal: AbortSignal;
}

// Asks the tool that the user's correction names whether a lost call arrived.
async function probeCall(parts: CallParts, asked: AskedCheck): Promise<ProbeResult<SentReply>> {
  const server = asked.server;

  const isListed = await parts.waitForListing(server.id, asked.signal);

  const found = isListed ? findCheck(parts, asked) : null;

  if (found === null) {
    return { kind: 'unknown' };
  }

  const reply = await sendCall(parts, {
    ...found.reader,
    input: asked.intent.input,
    network: asked.network,
    signal: asked.signal,

    // The tool that checks may change things by now, and nobody said yes to that.
    checkAgain: () => {
      const latest = findCheck(parts, asked);

      if (latest === null || toVersion(latest.reader) !== toVersion(found.reader)) {
        throw buildUnsentError(`${asked.check} changed as the check was leaving`);
      }
    },
  });

  return pickCheckResult(reply, found.current.tool.outputSchema !== null);
}

interface FoundCheck {
  readonly current: Callable;
  readonly reader: Callable;
}

// The tool that was called and the one that checks, or null when the check would prove nothing, such as
// of a tool that changed since.
function findCheck(parts: CallParts, asked: AskedCheck): FoundCheck | null {
  const server = asked.server;
  const current = findCallable(parts, server.id, asked.tool);
  const reader = findCallable(parts, server.id, asked.check.slice(server.name.length + 1));

  return current !== null &&
    reader !== null &&
    isAllowed(parts, asked.intent, toVersion(current)) &&
    parts.findTrouble(server.id) === null
    ? { current, reader }
    : null;
}

function isAllowed(
  parts: Pick<CallParts, 'findAsk'>,
  intent: CallIntent,
  current: ToolVersion,
): boolean {
  return (
    current === findToldVersion(parts, intent) ||
    (current === intent.version && intent.changed === null)
  );
}

// Keeps the pictures with the call, so forgetting the call forgets them.
async function writeReply(
  files: Pick<Files, 'save'>,
  wired: Parameters<Files['save']>[0],
  actionID: string,
  sent: SentReply,
) {
  const pictures: string[] = [];

  for (const staged of sent.staged) {
    const saved = await files.save(
      wired,
      { staged },
      { copies: [{ type: 'kernel.action', id: actionID }] },
    );

    pictures.push(saved.id);
  }

  return done({
    text: sent.text,
    ...(sent.data === undefined ? {} : { data: sent.data }),
    pictures,
  });
}
