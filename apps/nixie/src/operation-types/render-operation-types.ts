import type { WireListing } from '@heynixie/contract';
import { isRecord } from '@zgeoff/std';

const HEADER = [
  '// Generated from the operations your capability reaches. Do not edit: run',
  '// bun run contract:operations and review the diff.',
  '',
].join('\n');

// The TypeScript types of each operation's input, output and refusal, printed from the JSON Schema of
// its listing, which fill the contract's open interface for the web client and every other client in the build.
export function renderOperationTypes(listings: readonly WireListing[]): string {
  const entries = listings
    .toSorted((left, right) => left.operation.localeCompare(right.operation))
    .map((listing) => renderEntry(listing));

  const body = entries.length === 0 ? '' : `\n${entries.join('\n\n')}\n`;

  return `${HEADER}declare module '@heynixie/contract' {\ninterface Operations {${body}}\n}\n`;
}

function renderEntry(listing: WireListing): string {
  const description = listing.description
    .split('\n')
    .map((line) => `  // ${line}`.trimEnd())
    .join('\n');

  const refusal = listing.refusal === null ? 'never' : renderSchema(listing.refusal, 2);
  const effects = listing.effects.length === 0 ? 'none' : listing.effects.join(', ');

  return [
    description,
    `  // effects: ${effects}`,
    `  readonly ${renderKey(listing.operation)}: {`,
    `    readonly input: ${renderSchema(listing.input, 2)};`,
    `    readonly output: ${renderSchema(listing.output, 2)};`,
    `    readonly refusal: ${refusal};`,
    '  };',
  ].join('\n');
}

// The JSON Schema subset zod writes. Anything else prints as unknown, which still typechecks and
// shows in the snapshot's diff.
function renderSchema(schema: unknown, depth: number): string {
  if (!isRecord(schema)) {
    return 'unknown';
  }

  if ('const' in schema) {
    return renderLiteral(schema['const']);
  }

  const union = schema['anyOf'] ?? schema['oneOf'];

  if (Array.isArray(union)) {
    return renderUnion(union.map((member) => renderSchema(member, depth)));
  }

  const values = schema['enum'];

  if (Array.isArray(values)) {
    return renderUnion(values.map((value: unknown) => renderLiteral(value)));
  }

  const type = schema['type'];

  if (Array.isArray(type)) {
    return renderUnion(
      type.map((member: unknown) => renderSchema({ ...schema, type: member }, depth)),
    );
  }

  return renderTyped(schema, type, depth);
}

function renderLiteral(value: unknown): string {
  if (typeof value !== 'string') {
    return JSON.stringify(value) ?? 'unknown';
  }

  const escaped = value.replaceAll('\\', String.raw`\\`).replaceAll("'", String.raw`\'`);

  return `'${escaped}'`;
}

function renderUnion(members: readonly string[]): string {
  const distinct = [...new Set(members)];

  return distinct.length === 0 ? 'never' : distinct.join(' | ');
}

function renderTyped(schema: Record<string, unknown>, type: unknown, depth: number): string {
  if (type === 'string') {
    return renderText(schema);
  }

  if (type === 'number' || type === 'integer') {
    return 'number';
  }

  if (type === 'boolean') {
    return 'boolean';
  }

  if (type === 'null') {
    return 'null';
  }

  if (type === 'array') {
    const item = renderSchema(schema['items'], depth);

    // A list of lists needs the parentheses too, or the second readonly is a syntax error.
    return isTopLevelUnion(item) || item.startsWith('readonly ')
      ? `readonly (${item})[]`
      : `readonly ${item}[]`;
  }

  if (type === 'object') {
    return renderObject(schema, depth);
  }

  return 'unknown';
}

// An ID says which subject it names, so the ID of one kind never fits a field that takes another. The
// name is optional, so any other string still fits.
function renderText(schema: Record<string, unknown>): string {
  const subjectType = schema['subjectType'];

  return schema['field'] === 'id' && typeof subjectType === 'string'
    ? `(string & { readonly subjectType?: ${renderLiteral(subjectType)} })`
    : 'string';
}

function isTopLevelUnion(text: string): boolean {
  let depth = 0;
  let index = 0;

  for (const character of text) {
    depth += '{(<['.includes(character) ? 1 : 0;
    depth -= '})>]'.includes(character) ? 1 : 0;

    if (depth === 0 && text.startsWith(' | ', index)) {
      return true;
    }

    index += 1;
  }

  return false;
}

function renderObject(schema: Record<string, unknown>, depth: number): string {
  const properties = isRecord(schema['properties']) ? schema['properties'] : {};
  const requiredNames: unknown[] = Array.isArray(schema['required']) ? schema['required'] : [];

  const required = new Set(requiredNames);

  const indent = '  '.repeat(depth + 1);
  const names = Object.keys(properties);

  if (names.length === 0) {
    return `Readonly<Record<string, ${renderAdditional(schema['additionalProperties'], depth)}>>`;
  }

  const lines = names.map((name, index) => {
    const property = properties[name];
    const optional = required.has(name) ? '' : '?';
    const mark = renderFieldMark(property);
    const gap = index === 0 ? '' : '\n';
    const comment = mark === null ? '' : `${gap}${indent}// ${mark}\n`;

    return `${comment}${indent}readonly ${renderKey(name)}${optional}: ${renderSchema(property, depth + 1)};`;
  });

  return `{\n${lines.join('\n')}\n${'  '.repeat(depth)}}`;
}

// JSON Schema leaves an object open to any key unless additionalProperties is false.
function renderAdditional(additional: unknown, depth: number): string {
  if (additional === false) {
    return 'never';
  }

  return isRecord(additional) ? renderSchema(additional, depth) : 'unknown';
}

function renderFieldMark(property: unknown): string | null {
  if (!isRecord(property) || typeof property['field'] !== 'string') {
    return null;
  }

  const subjectType = property['subjectType'];

  return typeof subjectType === 'string'
    ? `field: ${property['field']} of ${subjectType}`
    : `field: ${property['field']}`;
}

// Written as the formatter writes them, so formatting the generated file changes only its layout.
function renderKey(name: string): string {
  return /^[A-Za-z_$][\w$]*$/u.test(name) ? name : renderLiteral(name);
}
