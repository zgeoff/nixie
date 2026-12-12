import { createHash } from 'node:crypto';
import type { FrameInput } from '@heynixie/wire/loop';
import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import type { OutputAPI } from './add-output-format';

type JSONRecord = Record<string, unknown>;

export type ToolShapes =
  | { readonly type: 'shaped'; readonly payload: JSONRecord }
  | { readonly type: 'refused'; readonly detail: string };

// The provider package sends every tool as loaded, so the adapter writes each API's tool search
// shapes into the request body the package built. An input it cannot shape is refused here, before
// it reaches the API, because each request of that input would fail the same way.
export function addToolShapes(api: OutputAPI, payload: unknown, input: FrameInput): ToolShapes {
  try {
    return { type: 'shaped', payload: writeToolShapes(api, payload, input) };
  } catch (error) {
    if (error instanceof UnshapedInputError) {
      return { type: 'refused', detail: error.message };
    }

    throw error;
  }
}

class UnshapedInputError extends Error {
  override name = 'UnshapedInputError';
}

function writeToolShapes(api: OutputAPI, payload: unknown, input: FrameInput): JSONRecord {
  if (!isRecord(payload)) {
    throw new UnshapedInputError('the provider package built a request body that is not an object');
  }

  const declared = new Set(input.tools.map((tool) => tool.name));

  const inputCalls = collectInputCalls(input);

  const undeclared = [...inputCalls.loads.values()]
    .flatMap((load) => load.names)
    .find((name) => !declared.has(name));

  if (undeclared !== undefined) {
    throw new UnshapedInputError(`a result loads ${undeclared}, a tool the input lacks`);
  }

  return match(api)
    .with('anthropic-messages', () => addMessagesShapes(payload, input, inputCalls))
    .with('openai-responses', () => addResponsesShapes(payload, input, inputCalls))
    .exhaustive();
}

// A load names the tools a result loads, and the input's ID of the call that result answers.
interface Load {
  readonly callID: string;
  readonly names: readonly string[];
}

// The input's calls in order, and each load keyed by its call's place among them. The package
// sends each call in the same order, and may rewrite its ID, or repeat one the provider repeated.
interface InputCalls {
  readonly count: number;
  readonly loads: ReadonlyMap<number, Load>;
}

// A result that loads nothing keeps its content, as any result does.
function collectInputCalls(input: FrameInput): InputCalls {
  const loads = new Map<number, Load>();

  let count = 0;
  let firstPlace = 0;
  let callIDs: readonly string[] = [];

  for (const message of input.messages) {
    if (message.role === 'assistant') {
      callIDs = message.content.flatMap((block) => (block.type === 'call' ? [block.id] : []));
      firstPlace = count;
      count += callIDs.length;
    } else if (message.role === 'result') {
      const callID = callIDs[message.call];
      const names = message.loads ?? [];

      if (callID !== undefined && names.length > 0) {
        loads.set(firstPlace + message.call, { callID, names });
      }
    }
  }

  return { count, loads };
}

// Messages API: the package sends the input's tools in order, then a deferred placeholder of its
// own, and renames a few tools on a plan login. The API refuses a deferred tool that holds a cache
// breakpoint, and a list in which every tool is deferred.
function addMessagesShapes(
  payload: JSONRecord,
  input: FrameInput,
  inputCalls: InputCalls,
): JSONRecord {
  const tools = toRecords(payload['tools']);
  const isDeferred = input.tools.map((tool) => tool.isDeferred === true);
  const lastLoaded = isDeferred.lastIndexOf(false);

  if (input.tools.length > 0 && lastLoaded === -1) {
    throw new UnshapedInputError('every tool of the input is deferred');
  }

  const sentNames = new Map(
    input.tools.map((tool, index) => [tool.name, getSentName(tools, index)]),
  );

  const breakpoint = tools.find(
    (tool, index) => isDeferred[index] === true && 'cache_control' in tool,
  )?.['cache_control'];

  const shapedTools = tools.map((tool, index) =>
    toShapedTool(tool, {
      isDeferred: isDeferred[index] === true,
      breakpoint: index === lastLoaded ? breakpoint : undefined,
    }),
  );

  const matcher = buildLoadMatcher(inputCalls);

  const toShapedBlock = (block: JSONRecord): JSONRecord => {
    if (block['type'] === 'tool_use') {
      matcher.addCall(String(block['id']), block);

      return block;
    }

    const load =
      block['type'] === 'tool_result' ? matcher.findLoad(String(block['tool_use_id'])) : undefined;

    if (load === undefined) {
      return block;
    }

    const references = load.names.map((name) => ({
      type: 'tool_reference',
      tool_name: sentNames.get(name),
    }));

    return { ...block, content: references };
  };

  const messages = toRecords(payload['messages']).map((message) =>
    toShapedMessage(message, toShapedBlock),
  );

  matcher.checkEveryLoadSent();

  return { ...payload, tools: shapedTools, messages };
}

function toRecords(value: unknown): JSONRecord[] {
  const entries: unknown[] = Array.isArray(value) ? value : [];

  return entries.filter((entry) => isRecord(entry));
}

// The input's tool at a place is the payload's tool at the same place.
function getSentName(tools: readonly JSONRecord[], index: number): string {
  const name = tools[index]?.['name'];

  if (typeof name !== 'string') {
    throw new UnshapedInputError(`the provider package sent no tool in the input's place ${index}`);
  }

  return name;
}

// The breakpoint is set only on the last tool that is loaded, when a deferred tool held it.
interface ToolShape {
  readonly isDeferred: boolean;
  readonly breakpoint: unknown;
}

// A deferred tool gives up the breakpoint the package put on it, to the last tool that is loaded.
function toShapedTool(tool: JSONRecord, shape: ToolShape): JSONRecord {
  if (shape.isDeferred) {
    const { cache_control: _breakpoint, ...definition } = tool;

    return { ...definition, defer_loading: true };
  }

  return shape.breakpoint === undefined ? tool : { ...tool, cache_control: shape.breakpoint };
}

// A sent load is a load, with the call the package sent for it.
interface SentLoad extends Load {
  readonly call: JSONRecord;
}

interface LoadMatcher {
  readonly addCall: (id: string, call: JSONRecord) => void;
  readonly findLoad: (id: string) => SentLoad | undefined;
  readonly checkEveryLoadSent: () => void;
}

// The adapter gives the matcher the payload's calls and results in the order the package sent
// them. A result answers the first call before it that carries its ID and has no result yet.
function buildLoadMatcher(inputCalls: InputCalls): LoadMatcher {
  const calls: { readonly id: string; readonly call: JSONRecord }[] = [];

  const answered = new Set<number>();

  const findLoad = (id: string): SentLoad | undefined => {
    const place = calls.findIndex((call, index) => call.id === id && !answered.has(index));
    const sent = calls[place];

    if (sent === undefined) {
      return undefined;
    }

    answered.add(place);

    const load = inputCalls.loads.get(place);

    return load === undefined ? undefined : { ...load, call: sent.call };
  };

  // A load whose result the payload lacks would never reach the model, so the request stops here.
  const checkEveryLoadSent = (): void => {
    if (calls.length !== inputCalls.count) {
      throw new UnshapedInputError(
        `the provider package sent ${calls.length} calls for the input's ${inputCalls.count}`,
      );
    }

    const missing = [...inputCalls.loads].find(([place]) => !answered.has(place));

    if (missing !== undefined) {
      throw new UnshapedInputError(
        `the provider package sent no result for call ${missing[1].callID}, which loads tools`,
      );
    }
  };

  return {
    addCall: (id, call) => {
      calls.push({ id, call });
    },
    findLoad,
    checkEveryLoadSent,
  };
}

// A message that is not a list of blocks holds no call and no result, and stays as it is.
function toShapedMessage(
  message: JSONRecord,
  toShapedBlock: (block: JSONRecord) => JSONRecord,
): JSONRecord {
  if (!Array.isArray(message['content'])) {
    return message;
  }

  const content = message['content'].map((block: unknown) =>
    isRecord(block) ? toShapedBlock(block) : block,
  );

  return message['role'] === 'user' ? { ...message, content } : message;
}

// Responses API: the package declares the tools at the top level, or in an additional_tools item
// at the head of the input, by model. The pair's call ID is the search call's with a fixed suffix,
// and a long one is cut and given a hash of the whole ID, so one input gives one payload.
function addResponsesShapes(
  payload: JSONRecord,
  input: FrameInput,
  inputCalls: InputCalls,
): JSONRecord {
  const deferred = new Set(
    input.tools.flatMap((tool) => (tool.isDeferred === true ? [tool.name] : [])),
  );

  const items = toRecords(payload['input']);

  const definitions = new Map(
    [
      ...toRecords(payload['tools']),
      ...items.flatMap((item) =>
        item['type'] === 'additional_tools' ? toRecords(item['tools']) : [],
      ),
    ].map((tool) => [String(tool['name']), tool]),
  );

  const matcher = buildLoadMatcher(inputCalls);

  const toFoundDefinition = (name: string): JSONRecord => {
    const definition = definitions.get(name);

    if (definition === undefined) {
      throw new UnshapedInputError(`the provider package declared no tool ${name}`);
    }

    return { ...definition, defer_loading: true };
  };

  const shapedInput = items.flatMap((item): JSONRecord[] => {
    if (item['type'] === 'additional_tools') {
      return [{ ...item, tools: toLoadedTools(toRecords(item['tools']), deferred) }];
    }

    const callID = String(item['call_id']);

    if (item['type'] === 'function_call') {
      matcher.addCall(callID, item);

      return [item];
    }

    const load = item['type'] === 'function_call_output' ? matcher.findLoad(callID) : undefined;

    if (load === undefined) {
      return [item];
    }

    const pairID = toPairID(callID);

    return [
      item,
      {
        type: 'tool_search_call',
        call_id: pairID,
        execution: 'client',
        status: 'completed',
        arguments: parseArguments(load.call['arguments']),
      },
      {
        type: 'tool_search_output',
        call_id: pairID,
        execution: 'client',
        status: 'completed',
        tools: load.names.map((name) => toFoundDefinition(name)),
      },
    ];
  });

  matcher.checkEveryLoadSent();

  const shaped = { ...payload, input: shapedInput };

  // A top-level list the package left out stays out, so the body changes only where it must.
  return Array.isArray(payload['tools'])
    ? { ...shaped, tools: toLoadedTools(toRecords(payload['tools']), deferred) }
    : shaped;
}

function toLoadedTools(tools: readonly JSONRecord[], deferred: ReadonlySet<string>): JSONRecord[] {
  return tools.filter((tool) => !deferred.has(String(tool['name'])));
}

const pairIDSuffix = '_tool_search';

// The Responses API takes a unique tool search call ID of at most 64 characters, and the package
// sends a call ID of up to 64. A cut alone would give 2 IDs that share a prefix one pair ID.
const maxPairIDLength = 64;
const pairIDHashLength = 12;

function toPairID(callID: string): string {
  const pairID = `${callID}${pairIDSuffix}`;

  if (pairID.length <= maxPairIDLength) {
    return pairID;
  }

  const hash = createHash('sha256').update(callID).digest('hex').slice(0, pairIDHashLength);
  const prefixLength = maxPairIDLength - pairIDSuffix.length - pairIDHashLength - 1;

  return `${callID.slice(0, prefixLength)}_${hash}${pairIDSuffix}`;
}

function parseArguments(value: unknown): unknown {
  if (typeof value !== 'string') {
    return {};
  }

  try {
    const parsed: unknown = JSON.parse(value);

    return parsed;
  } catch {
    return {};
  }
}
