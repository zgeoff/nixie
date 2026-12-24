import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { jsonObjectSchema } from '../schema/json-object-schema.ts';
import { ServerFaultError } from '../server-fault-error.ts';
import type { LeftOutTool, ListedTool, Listing } from '../types.ts';
import { buildToolForm } from './build-tool-form.ts';
import { collectArgumentForms } from './collect-argument-forms.ts';
import { toInputSchema } from './to-input-schema.ts';
import { toOutputSchema } from './to-output-schema.ts';
import { toToolName } from './to-tool-name.ts';

const MAX_TOOLS = 200;
const MAX_FORM_BYTES = 64 * 1024;

// The names a rule and a request header both take.
const TOOL_NAME = /^[A-Za-z0-9._-]{1,128}$/u;

// The tools of a listing that nixie can offer, and each that it can't with the reason. It throws on a
// listing that is wrong as a whole.
export function buildListedTools(
  serverName: string,
  listing: readonly JsonObject[],
): Pick<Listing, 'tools' | 'leftOut'> {
  if (listing.length > MAX_TOOLS) {
    throw new ServerFaultError(`the server lists more than ${MAX_TOOLS} tools`);
  }

  const names = listing
    .map((tool) => tool['name'])
    .filter((name) => typeof name === 'string' && TOOL_NAME.test(name));

  if (new Set(names).size !== names.length) {
    throw new ServerFaultError('the server lists two tools with one name');
  }

  const forms = listing.flatMap((tool) => [tool['inputSchema'], tool['outputSchema']]);

  if (forms.some((form) => toBytes(form ?? null) > MAX_FORM_BYTES)) {
    throw new ServerFaultError('the server lists a tool whose form is over 64 KiB');
  }

  const tools: ListedTool[] = [];
  const leftOut: LeftOutTool[] = [];

  const taken = new Set<string>();

  for (const listed of listing) {
    const read = parseTool(serverName, listed, taken);

    if (read.kind === 'left-out') {
      leftOut.push({ name: toShownName(listed['name']), reason: read.reason });
      continue;
    }

    tools.push(read.tool);
    taken.add(toToolName(serverName, read.tool.name).toLowerCase());
  }

  return { tools, leftOut };
}

function toBytes(value: unknown): number {
  return new Blob([JSON.stringify(value)]).size;
}

type ParsedTool =
  | { readonly kind: 'tool'; readonly tool: ListedTool }
  | { readonly kind: 'left-out'; readonly reason: string };

// The longest name that every model provider takes.
const MAX_MODEL_NAME_CHARS = 64;

const hintsSchema = z.object({
  readOnlyHint: z.boolean().optional(),
  destructiveHint: z.boolean().optional(),
  idempotentHint: z.boolean().optional(),
  openWorldHint: z.boolean().optional(),
});

function parseTool(serverName: string, listed: JsonObject, taken: ReadonlySet<string>): ParsedTool {
  const name = listed['name'];

  if (typeof name !== 'string' || !TOOL_NAME.test(name)) {
    return leaveOut('its name must be letters, digits, dots, hyphens and underscores');
  }

  const modelName = toToolName(serverName, name);

  if (modelName.length > MAX_MODEL_NAME_CHARS) {
    return leaveOut(
      `its name is too long, because with the server's name it takes over ${MAX_MODEL_NAME_CHARS} characters`,
    );
  }

  if (taken.has(modelName.toLowerCase())) {
    return leaveOut(
      'another tool of the server has the same name but for a dot, a hyphen or a capital',
    );
  }

  const hints = hintsSchema.optional().safeParse(listed['annotations']);

  if (!hints.success) {
    return leaveOut('what it says about itself is neither true nor false');
  }

  const input = jsonObjectSchema.safeParse(listed['inputSchema']).data;
  const inputForm = input === undefined ? null : buildToolForm(input);

  if (inputForm === null || toInputSchema(inputForm) === null) {
    return leaveOut("nixie can't check its input against the form that it gives");
  }

  if (isMissingArgument(inputForm)) {
    return leaveOut("it needs an argument that its form doesn't name");
  }

  const output = z.optional(jsonObjectSchema).safeParse(listed['outputSchema']);
  const outputForm = output.data === undefined ? null : buildToolForm(output.data);

  const isOutputUnread =
    !output.success ||
    (output.data !== undefined && (outputForm === null || toOutputSchema(outputForm) === null));

  if (isOutputUnread) {
    return leaveOut("nixie can't check its answer against the form that it gives");
  }

  const description = listed['description'];
  const words = typeof description === 'string' ? description.trim() : '';
  const isReadOnly = hints.data?.readOnlyHint === true;

  return {
    kind: 'tool',
    tool: {
      name,
      description: words === '' ? 'The server says nothing about this tool.' : words,
      inputSchema: inputForm,
      outputSchema: outputForm,

      // A tool with no hint counts as one that changes things and can't be undone.
      isReadOnly,
      isUndoable: isReadOnly || hints.data?.destructiveHint === false,
    },
  };
}

function leaveOut(reason: string): ParsedTool {
  return { kind: 'left-out', reason };
}

// nixie refuses an argument that the form doesn't name, so no call could ever fit.
function isMissingArgument(form: JsonObject): boolean {
  const required = Array.isArray(form['required']) ? form['required'] : [];
  const named = collectArgumentForms(form);

  return required.some((name) => typeof name === 'string' && !named.has(name));
}

const MAX_SHOWN_NAME_CHARS = 128;

function toShownName(name: unknown): string {
  return typeof name === 'string' && name.trim() !== ''
    ? name.slice(0, MAX_SHOWN_NAME_CHARS).toWellFormed()
    : 'a tool with no name';
}
