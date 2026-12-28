import { isRecord } from './is-record.ts';
import type { Fields } from './types.ts';

// Refuse routing overrides even when the fixed upstream would ignore them.
const routingFields = ['models', 'fallbacks', 'route', 'plugins'] as const;

const standardValues: Readonly<
  Record<'speed' | 'service_tier' | 'inference_geo', readonly unknown[]>
> = {
  speed: ['standard', null],
  service_tier: ['auto', 'standard_only', null],
  inference_geo: ['global', null],
};

// The refusal of a body that could bill more than the route's model at the route's prices, or null
// for a body that cannot. It reads the body's own fields and the entries of its tools, never a
// message or a tool's input, which can hold any key.
export function findBodyRefusal(body: Fields, model: string): string | null {
  const field = routingFields.find((name) => Object.hasOwn(body, name));

  if (field !== undefined) {
    return `the model gateway counts only ${model}, so it refuses a request that sets ${field}`;
  }

  if (Object.hasOwn(body, 'provider')) {
    return 'The preview uses Anthropic for every request. Remove the provider field.';
  }

  for (const name of ['speed', 'service_tier', 'inference_geo'] as const) {
    if (Object.hasOwn(body, name) && !standardValues[name].includes(body[name])) {
      return `the model gateway prices only the standard ${name}, so it refuses this ${name}`;
    }
  }

  const tools = body['tools'];

  if (Array.isArray(tools) && !tools.every((tool) => isClientTool(tool))) {
    return 'the model gateway counts only tokens of its own model, so it refuses a tool that the model API runs';
  }

  return null;
}

// A tool that the caller defines and runs has no type, or the type `custom`. The model API can run a
// tool of another type, such as a web search, and bill it apart from the tokens, so the gateway
// refuses every other type.
function isClientTool(tool: unknown): boolean {
  if (!isRecord(tool) || Object.hasOwn(tool, 'model')) {
    return false;
  }

  return tool['type'] === undefined || tool['type'] === 'custom';
}
