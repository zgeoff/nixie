import type { ToolShapes } from './build-input.ts';

type JSONRecord = Record<string, unknown>;

// The suffix that turns the search call's ID into the ID of the Responses pair. A fixed suffix
// gives the same bytes for the same input on every request.
export const searchPairSuffix = '_tool_search';

// The payload hook the design gives each adapter, written by hand: it takes the request body the
// provider package built from an unchanged tool list and returns the body with the design's shapes.
// It throws on a body it cannot shape, so a misfire never reaches the API.
export function writeToolShapes(api: 'anthropic-messages' | 'openai-responses', body: JSONRecord, shapes: ToolShapes): JSONRecord {
  const loads = new Map(Object.entries(shapes.loadsByCallID).map(([id, names]) => [id.split('|')[0] ?? id, names]));
  const deferred = new Set(shapes.deferred);

  return api === 'anthropic-messages' ? writeMessagesShapes(body, deferred, loads) : writeResponsesShapes(body, deferred, loads);
}

// Messages API: every tool stays in the list, each deferred one with defer_loading, and a result
// that loads tools holds one tool_reference block for each, in place of its content. Each name is
// the name the package sent for that tool, which on a plan login can differ from the input's.
function writeMessagesShapes(body: JSONRecord, deferred: ReadonlySet<string>, loads: ReadonlyMap<string, readonly string[]>): JSONRecord {
  const tools = readRecords(body['tools']);
  const sentNames = new Set(tools.map((tool) => String(tool['name'])));

  const shapedTools = tools.map((tool) => {
    if (!deferred.has(String(tool['name']))) {
      return tool;
    }

    if ('cache_control' in tool) {
      throw new Error(`the package put its cache breakpoint on the deferred tool ${String(tool['name'])}`);
    }

    return { ...tool, defer_loading: true };
  });

  const messages = readRecords(body['messages']).map((message) => {
    if (message['role'] !== 'user' || !Array.isArray(message['content'])) {
      return message;
    }

    const content = readRecords(message['content']).map((block) => {
      const names = block['type'] === 'tool_result' ? loads.get(String(block['tool_use_id'])) : undefined;

      if (names === undefined) {
        return block;
      }

      for (const name of names) {
        if (!sentNames.has(name)) {
          throw new Error(`the package sent no tool named ${name}`);
        }
      }

      return { ...block, content: names.map((name) => ({ type: 'tool_reference', tool_name: name })) };
    });

    return { ...message, content };
  });

  return { ...body, tools: shapedTools, messages };
}

// Responses API: each deferred tool leaves the tool list, and after the result of a search that
// loads tools comes a completed tool_search_call and tool_search_output pair, which holds the
// definition the package built for each tool found. For a model whose entry allows it, such as
// gpt-6-luna, the package sends no top-level tools and declares them all in an additional_tools
// item at the head of the input, so that item is the tool list here.
function writeResponsesShapes(body: JSONRecord, deferred: ReadonlySet<string>, loads: ReadonlyMap<string, readonly string[]>): JSONRecord {
  const tools = readRecords(body['tools']);
  const input = readRecords(body['input']).map((item) =>
    item['type'] === 'additional_tools' ? { ...item, tools: readRecords(item['tools']).filter((tool) => !deferred.has(String(tool['name']))) } : item,
  );
  const declared = [...tools, ...readRecords(body['input']).flatMap((item) => (item['type'] === 'additional_tools' ? readRecords(item['tools']) : []))];
  const definitions = new Map(declared.map((tool) => [String(tool['name']), tool]));
  const callArguments = new Map(
    input.filter((item) => item['type'] === 'function_call').map((item) => [String(item['call_id']), parseArguments(item['arguments'])]),
  );

  const shapedInput = input.flatMap((item) => {
    const callID = String(item['call_id']);
    const names = item['type'] === 'function_call_output' ? loads.get(callID) : undefined;

    if (names === undefined) {
      return [item];
    }

    const found = names.map((name) => {
      const definition = definitions.get(name);

      if (definition === undefined) {
        throw new Error(`the package sent no tool named ${name}`);
      }

      return { ...definition, defer_loading: true };
    });
    const pairID = `${callID}${searchPairSuffix}`;

    return [
      item,
      { type: 'tool_search_call', call_id: pairID, execution: 'client', status: 'completed', arguments: callArguments.get(callID) ?? {} },
      { type: 'tool_search_output', call_id: pairID, execution: 'client', status: 'completed', tools: found },
    ];
  });

  return { ...body, tools: tools.filter((tool) => !deferred.has(String(tool['name']))), input: shapedInput };
}

function readRecords(value: unknown): JSONRecord[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.filter((entry): entry is JSONRecord => typeof entry === 'object' && entry !== null && !Array.isArray(entry));
}

function parseArguments(value: unknown): unknown {
  if (typeof value !== 'string') {
    return value ?? {};
  }

  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}
