import type { Listing } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { toCamel } from './to-camel.ts';
import type { ScriptWords } from './types.ts';

// The short text that the tool itself carries. The wording is still to be tuned, so this stands in for it.
export function renderGuide(operations: readonly string[]): string {
  const areas = [...new Set(operations.map((operation) => toCamel(operation.split('.')[0] ?? '')))];

  return [
    'Runs JavaScript that uses nixie. Write the body of an async function, and return what you want to see.',
    'await nixie.<area>.<action>(input) does one thing, and throws when it is refused. Write that name in full each time. Use Promise.all for what can happen at once.',
    `nixie.scripts.help({ area }) says what an area can do and what each action takes. The areas are ${areas.join(', ')}.`,
    'There is no fetch, no file and no timer. A script that needs an answer from the user waits for it, and you hear the rest later.',
  ].join('\n');
}

// What one area can do, as signatures with each operation's own description.
export function renderHelp(
  listings: readonly Listing[],
  area: string | null,
  words: ScriptWords,
  zone: string,
): string {
  const found = listings.filter(
    (listing) => area === null || toCamel(listing.operation.split('.')[0] ?? '') === toCamel(area),
  );

  if (found.length === 0) {
    return `nixie has no area named ${area ?? ''}`;
  }

  return found
    .map((listing) => {
      const name = toCamel(listing.operation);

      if (area === null) {
        return `nixie.${name}: ${listing.description}`;
      }

      const input = renderType(words.buildSchema(listing.input, zone));
      const output = renderType(words.buildSchema(listing.output, zone));

      return `// ${listing.description}\nnixie.${name}(${input}): ${output}`;
    })
    .join('\n\n');
}

function renderType(schema: unknown): string {
  if (!isRecord(schema)) {
    return 'unknown';
  }

  if ('const' in schema) {
    return JSON.stringify(schema['const']);
  }

  if (Array.isArray(schema['enum'])) {
    return schema['enum'].map((value) => JSON.stringify(value)).join(' | ');
  }

  const branches: unknown = schema['anyOf'] ?? schema['oneOf'];

  if (Array.isArray(branches)) {
    return branches.map((branch) => renderBranch(branch)).join(' | ');
  }

  if (schema['type'] === 'array') {
    return `(${renderType(schema['items'])})[]`;
  }

  return isRecord(schema['properties'])
    ? renderFields(schema['properties'], schema['required'])
    : String(schema['type'] ?? 'unknown');
}

// A branch can say what choosing it means, such as when a trigger fires.
function renderBranch(branch: unknown): string {
  const said = isRecord(branch) ? branch['description'] : undefined;

  return typeof said === 'string' ? `${renderType(branch)} /* ${said} */` : renderType(branch);
}

function renderFields(fields: Readonly<Record<string, unknown>>, required: unknown): string {
  const shown = Object.entries(fields).map(([name, field]) => {
    const isRequired = Array.isArray(required) && required.includes(name);
    const said = isRecord(field) ? field['description'] : undefined;
    const note = typeof said === 'string' ? ` /* ${said} */` : '';

    return `${name}${isRequired ? '' : '?'}: ${renderType(field)}${note}`;
  });

  return shown.length === 0 ? '{}' : `{ ${shown.join('; ')} }`;
}
