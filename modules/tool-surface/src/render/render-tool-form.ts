import type { SchemaNode } from '@heynixie/agent';
import { isRecord } from '@zgeoff/std';
import { match } from 'ts-pattern';
import { findReferredSchema } from '../schema/find-referred-schema.ts';
import type { SchemaPlace } from '../schema/find-referred-schema.ts';
import { listSchemaBranches } from '../schema/list-schema-branches.ts';
import { buildFormExample } from './build-form-example.ts';
import { formatRange } from './format-range.ts';

export interface ToolForm {
  readonly name: string;
  readonly description: string;

  // The operation's own input schema, with its field marks.
  readonly input: SchemaNode;
}

// A tool's form as text: what it does, each field in plain words, and an example of an input. The
// model never reads a raw schema as text.
export function renderToolForm(form: ToolForm): string {
  const place = { root: form.input, followed: new Set<string>() };
  const fields = renderInner(form.input, place, '');

  return [
    `${form.name}: ${form.description}`,
    ...(fields.length === 0 ? ['Its input is empty.'] : ['Its input:', ...fields]),
    `Example input: ${JSON.stringify(buildFormExample(form.input, place))}`,
  ].join('\n');
}

// The lines for what a value holds: a line for each field of an object, and for each shape of a
// value that takes more than one.
function renderInner(node: SchemaNode, place: SchemaPlace, indent: string): readonly string[] {
  const opened = findReferredSchema(node, place);

  if (opened === null) {
    return [];
  }

  if (isRecord(opened.node['properties'])) {
    return renderFields(opened.node, opened.place, indent);
  }

  if (isRecord(opened.node['items'])) {
    return renderInner(opened.node['items'], opened.place, indent);
  }

  const shapes = listShapes(opened.node);
  const [only] = shapes;

  if (only !== undefined && shapes.length === 1) {
    return renderInner(only, opened.place, indent);
  }

  const inner = shapes.map((shape) => renderInner(shape, opened.place, `${indent}  `));

  // Shapes with nothing inside are all in the field's own line.
  if (inner.every((lines) => lines.length === 0)) {
    return [];
  }

  return shapes.flatMap((shape, index) =>
    [[`${indent}- ${describeField(shape, opened.place)}`], inner[index] ?? []].flat(),
  );
}

function renderFields(node: SchemaNode, place: SchemaPlace, indent: string): readonly string[] {
  const properties = isRecord(node['properties']) ? node['properties'] : {};
  const listed = node['required'];
  const required: readonly unknown[] = Array.isArray(listed) ? listed : [];

  return Object.entries(properties).flatMap(([name, field]) => {
    if (!isRecord(field)) {
      return [];
    }

    const optional = required.includes(name) ? '' : ' (may be left out)';
    const line = `${indent}- ${name}${optional}: ${describeField(field, place)}`;

    return [[line], renderInner(field, place, `${indent}  `)].flat();
  });
}

// What a field takes, then its own description.
function describeField(node: SchemaNode, place: SchemaPlace): string {
  const description = findReferredSchema(node, place)?.node['description'];
  const type = describeType(node, place);

  return typeof description === 'string' ? `${type}. ${description}` : type;
}

function describeType(node: SchemaNode, place: SchemaPlace): string {
  const opened = findReferredSchema(node, place);

  if (opened === null) {
    return 'the same shape again';
  }

  const schema = opened.node;
  const marked = describeMarked(schema);

  if (marked !== null) {
    return isNullable(schema) ? `${marked}, or null` : marked;
  }

  if (schema['const'] !== undefined) {
    return JSON.stringify(schema['const']);
  }

  if (Array.isArray(schema['enum'])) {
    return `one of ${schema['enum'].map((option) => JSON.stringify(option)).join(', ')}`;
  }

  const branches = listSchemaBranches(schema);

  if (branches.length > 0) {
    const types = branches.map((branch) => describeType(branch, opened.place));

    return [...new Set(types)].join(', or ');
  }

  return describePlain(schema, opened.place);
}

// A field with a mark takes other text than its schema says.
function describeMarked(schema: SchemaNode): string | null {
  return match(schema['field'])
    .with('time', () => "a date and time, such as 2027-01-01T09:00, read in the user's zone")
    .with('id', 'subject', () => 'an ID')
    .with('file', () => 'the ID of a file')
    .otherwise(() => null);
}

function isNullable(schema: SchemaNode): boolean {
  return listSchemaBranches(schema).some((branch) => branch['type'] === 'null');
}

function describePlain(schema: SchemaNode, place: SchemaPlace): string {
  return match(schema['type'])
    .with('string', () => {
      const length = formatRange(schema['minLength'], schema['maxLength']);

      return length === null ? 'text' : `text of ${length} characters`;
    })
    .with('integer', () => describeNumber('a whole number', schema))
    .with('number', () => describeNumber('a number', schema))
    .with('boolean', () => 'true or false')
    .with('null', () => 'null')
    .with('array', () => {
      const count = formatRange(schema['minItems'], schema['maxItems']);
      const items = isRecord(schema['items']) ? describeType(schema['items'], place) : 'any value';

      return count === null ? `a list, each ${items}` : `a list of ${count} items, each ${items}`;
    })
    .with('object', () => {
      const values = schema['additionalProperties'];

      return isRecord(schema['properties']) || !isRecord(values)
        ? 'an object'
        : `an object that gives each name ${describeType(values, place)}`;
    })
    .otherwise(() => 'any value');
}

function describeNumber(type: string, schema: SchemaNode): string {
  const range = formatRange(schema['minimum'], schema['maximum']);

  return range === null ? type : `${type}, ${range}`;
}

function listShapes(schema: SchemaNode): readonly SchemaNode[] {
  return listSchemaBranches(schema).filter((branch) => branch['type'] !== 'null');
}
