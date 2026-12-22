import type { EffectDeclaration } from '@heynixie/policy/rules';
import { hasQueuedEffect } from '@heynixie/policy/rules';
import { z } from 'zod';
import { isPriceMicros } from './paid/is-price-micros';
import { buildSchemaParser } from './schema/build-schema-parser';
import { buildZodParser } from './schema/build-zod-parser';
import { deriveJSONSchema } from './schema/derive-json-schema';
import { fillToolText } from './text/fill-tool-text';
import type {
  JsonSchema,
  JsonToolDefinition,
  RegisteredTool,
  ToolDefinition,
  ToolRegistry,
  ToolSource,
} from './types';

// The registry of nixie's own tools and of each source's tools. nixie's own tool wins a name clash.
// It fills the `{{ }}` variables of each own tool's text once, with `textValues`; null leaves text
// from outside, such as a proxied tool's, as written.
export function buildToolRegistry(
  definitions: readonly (ToolDefinition | JsonToolDefinition)[],
  textValues: ReadonlyMap<string, string> | null,
  sources: readonly ToolSource[] = [],
): ToolRegistry {
  const tools = new Map<string, RegisteredTool>();

  for (const written of definitions) {
    const registered = buildRegisteredTool(written, textValues);

    if (tools.has(registered.definition.name)) {
      throw new Error(`the tool ${registered.definition.name} is defined twice`);
    }

    assertDefinition(registered.definition);

    tools.set(registered.definition.name, registered);
  }

  return {
    get toolNames() {
      const own = [...tools.keys()];

      const known = new Set(own);

      return [
        ...own,
        ...sources.flatMap((source) => source.toolNames()).filter((name) => !known.has(name)),
      ];
    },
    get serverIDs() {
      return [...new Set(sources.flatMap((source) => source.serverIDs?.() ?? []))];
    },
    findTool: (name) => tools.get(name) ?? findInSources(sources, name),
    isOwnTool: (name) => tools.has(name),
    prepareTaskRun: async (names) => {
      await Promise.all(
        sources.map((source) => source.prepareTaskRun?.(names) ?? Promise.resolve()),
      );
    },
  };
}

// A tool that declares Zod schemas derives its JSON Schema once, here, and checks with the Zod
// schemas. A tool that has only JSON Schema checks with the JSON Schema checker.
function buildRegisteredTool(
  written: ToolDefinition | JsonToolDefinition,
  textValues: ReadonlyMap<string, string> | null,
): RegisteredTool {
  if (isZodDefinition(written)) {
    const input = deriveToolSchema(written, 'input');
    const output = deriveToolSchema(written, 'output');
    const derived: JsonToolDefinition = { ...written, input, output };

    return {
      definition: textValues === null ? derived : fillToolText(derived, textValues),
      parseInput: buildZodParser(
        written.parseRawInput ?? ((value) => written.input.safeParse(value)),
        input,
      ),
      parseOutput: buildZodParser((value) => written.output.safeParse(value), output),
    };
  }

  const definition = textValues === null ? written : fillToolText(written, textValues);

  return {
    definition,
    parseInput: buildSchemaParser(definition.input),
    parseOutput: buildSchemaParser(definition.output),
  };
}

function isZodDefinition(
  definition: ToolDefinition | JsonToolDefinition,
): definition is ToolDefinition {
  return definition.input instanceof z.ZodType && definition.output instanceof z.ZodType;
}

function deriveToolSchema(definition: ToolDefinition, io: 'input' | 'output'): JsonSchema {
  try {
    return deriveJSONSchema(definition[io], io);
  } catch (error) {
    throw new Error(
      `the ${io} schema of the tool ${definition.name} has no JSON Schema: ${error instanceof Error ? error.message : 'unknown'}`,
      { cause: error },
    );
  }
}

function assertDefinition(definition: JsonToolDefinition): void {
  if (definition.input['type'] !== 'object') {
    throw new Error(`the tool ${definition.name} needs an object input schema`);
  }

  assertDeclaration(definition, definition.declaration, definition.name);
  assertPaid(definition);

  for (const [variant, declaration] of Object.entries(definition.variants?.declarations ?? {})) {
    assertDeclaration(definition, declaration, `${definition.name}/${variant}`);
  }
}

function assertDeclaration(
  definition: JsonToolDefinition,
  declaration: EffectDeclaration,
  name: string,
): void {
  assertExecution(definition, declaration, name);
  assertResultSources(definition, declaration, name);
}

function assertExecution(
  definition: JsonToolDefinition,
  declaration: EffectDeclaration,
  name: string,
): void {
  const builtin = definition.pinHash === undefined ? name : undefined;
  const execution = hasQueuedEffect(declaration.effects, builtin) ? 'queued' : 'direct';

  // a queued tool whose prepare step adds the queued effect, such as a click that sends only unless
  // it follows a plain link, declares the reading effects alone
  const isPreparedQueue = definition.execution === 'queued' && definition.prepare !== undefined;

  if (definition.execution !== execution && !isPreparedQueue) {
    throw new Error(
      `the tool ${name} runs ${definition.execution}, but its effects make it ${execution}`,
    );
  }
}

function assertResultSources(
  definition: JsonToolDefinition,
  declaration: EffectDeclaration,
  name: string,
): void {
  const properties = definition.output['properties'];

  const fields =
    typeof properties === 'object' && properties !== null && !Array.isArray(properties)
      ? Object.keys(properties)
      : [];

  const sources = Object.keys(declaration.results);
  const unsourced = fields.filter((field) => !sources.includes(field));
  const unknown = sources.filter((field) => !fields.includes(field));

  if (definition.output['type'] !== 'object' || unsourced.length > 0 || unknown.length > 0) {
    throw new Error(
      `the tool ${name} needs an object result whose every field has a source: ` +
        `unsourced [${unsourced.join(', ')}], unknown [${unknown.join(', ')}]`,
    );
  }
}

function assertPaid(definition: JsonToolDefinition): void {
  if (definition.paid === undefined) {
    return;
  }

  const price = definition.paid.priceMicros;

  if (typeof price === 'number' && !isPriceMicros(price)) {
    throw new Error(`the paid tool ${definition.name} needs a price in whole micros above zero`);
  }

  if (definition.execution !== 'direct') {
    throw new Error(`the paid tool ${definition.name} runs direct, and a queued tool is not paid`);
  }
}

function findInSources(sources: readonly ToolSource[], name: string): RegisteredTool | null {
  for (const source of sources) {
    const found = source.findTool(name);

    if (found !== null) {
      return found;
    }
  }

  return null;
}
