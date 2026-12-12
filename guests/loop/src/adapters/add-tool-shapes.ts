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

  const loads = collectLoads(input);
  const undeclared = [...loads.values()].flat().find((name) => !declared.has(name));

  if (undeclared !== undefined) {
    throw new UnshapedInputError(`a result loads ${undeclared}, a tool the input lacks`);
  }

  return match(api)
    .with('anthropic-messages', () => addMessagesShapes(payload, input, loads))
    .with('openai-responses', () => addResponsesShapes(payload, input, loads))
    .exhaustive();
}

// The names each result loads, keyed by the ID of the call that result answers
type Loads = ReadonlyMap<string, readonly string[]>;

// A result that loads nothing keeps its content, as any result does.
function collectLoads(input: FrameInput): Loads {
  const loads = new Map<string, readonly string[]>();

  let callIDs: readonly string[] = [];

  for (const message of input.messages) {
    if (message.role === 'assistant') {
      callIDs = message.content.flatMap((block) => (block.type === 'call' ? [block.id] : []));
    } else if (message.role === 'result') {
      const callID = callIDs[message.call];
      const names = message.loads ?? [];

      if (callID !== undefined && names.length > 0) {
        loads.set(callID, names);
      }
    }
  }

  return loads;
}

// Messages API: the package sends the input's tools in order, then a deferred placeholder of its
// own, and renames a few tools on a plan login. The API refuses a deferred tool that holds a cache
// breakpoint, and a list in which every tool is deferred.
function addMessagesShapes(payload: JSONRecord, input: FrameInput, loads: Loads): JSONRecord {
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

  const found = new Set<string>();

  const toReferences = (block: JSONRecord): JSONRecord => {
    const callID = String(block['tool_use_id']);
    const names = block['type'] === 'tool_result' ? loads.get(callID) : undefined;

    if (names === undefined) {
      return block;
    }

    found.add(callID);

    const references = names.map((name) => ({
      type: 'tool_reference',
      tool_name: sentNames.get(name),
    }));

    return { ...block, content: references };
  };

  const messages = toRecords(payload['messages']).map((message) =>
    toShapedMessage(message, toReferences),
  );

  checkEveryLoadSent(loads, found);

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

function toShapedMessage(
  message: JSONRecord,
  toReferences: (block: JSONRecord) => JSONRecord,
): JSONRecord {
  if (message['role'] !== 'user' || !Array.isArray(message['content'])) {
    return message;
  }

  return { ...message, content: toRecords(message['content']).map((block) => toReferences(block)) };
}

// A load whose result the payload lacks would never reach the model, so the request stops here.
function checkEveryLoadSent(loads: Loads, found: ReadonlySet<string>): void {
  const missing = [...loads.keys()].find((callID) => !found.has(callID));

  if (missing !== undefined) {
    throw new UnshapedInputError(
      `the provider package sent no result for call ${missing}, which loads tools`,
    );
  }
}

// Responses API: the package declares the tools at the top level, or in an additional_tools item
// at the head of the input, by model. The pair's call ID is the search call's with a fixed suffix,
// so one input gives one payload.
function addResponsesShapes(payload: JSONRecord, input: FrameInput, loads: Loads): JSONRecord {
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

  const callArguments = new Map(
    items.flatMap((item) =>
      item['type'] === 'function_call'
        ? [[String(item['call_id']), parseArguments(item['arguments'])] as const]
        : [],
    ),
  );

  const sentLoads = new Map([...loads].map(([callID, names]) => [toSentCallID(callID), names]));
  const found = new Set<string>();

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
    const names = item['type'] === 'function_call_output' ? sentLoads.get(callID) : undefined;

    if (names === undefined) {
      return [item];
    }

    found.add(callID);

    const pairID = `${callID}_tool_search`;

    return [
      item,
      {
        type: 'tool_search_call',
        call_id: pairID,
        execution: 'client',
        status: 'completed',
        arguments: callArguments.get(callID) ?? {},
      },
      {
        type: 'tool_search_output',
        call_id: pairID,
        execution: 'client',
        status: 'completed',
        tools: names.map((name) => toFoundDefinition(name)),
      },
    ];
  });

  checkEveryLoadSent(sentLoads, found);

  const shaped = { ...payload, input: shapedInput };

  // A top-level list the package left out stays out, so the body changes only where it must.
  return Array.isArray(payload['tools'])
    ? { ...shaped, tools: toLoadedTools(toRecords(payload['tools']), deferred) }
    : shaped;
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

// The package sends the part of a Responses call ID before the bar, which holds the item ID.
function toSentCallID(callID: string): string {
  return callID.split('|')[0] ?? callID;
}

function toLoadedTools(tools: readonly JSONRecord[], deferred: ReadonlySet<string>): JSONRecord[] {
  return tools.filter((tool) => !deferred.has(String(tool['name'])));
}
