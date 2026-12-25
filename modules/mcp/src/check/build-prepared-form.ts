import {
  format,
  ignoredKeyword,
  schemaArrayKeyword,
  schemaKeyword,
  schemaMapKeyword,
} from '@cfworker/json-schema';
import type { Schema } from '@cfworker/json-schema';
import type { JsonObject } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { installStringFormats } from './install-string-formats.ts';
import { mapSubschemas } from './map-subschemas.ts';

export interface PreparedForm {
  readonly schema: Schema;

  // Every part of the form that is an object, at any depth.
  readonly nodes: readonly Schema[];
}

// cfworker walks a part with an address of its own once for each such part around it.
const MAX_ADDRESSES = 50;

// Copies a form into what cfworker checks as a caller expects, sharing no node with it, so a second
// copy never meets the addresses that the first left on its nodes. It throws on a form that can't
// work. The values of the keywords are already known to be of their types.
export function buildPreparedForm(form: JsonObject): PreparedForm {
  installStringFormats();

  const nodes: Schema[] = [];
  const schema = prepareNode(form, nodes);

  if (nodes.filter((node) => node.$id !== undefined).length > MAX_ADDRESSES) {
    throw new Error(`A form can have ${MAX_ADDRESSES} parts with an address at most`);
  }

  return { schema, nodes };
}

function prepareNode(node: object, nodes: Schema[]): Schema {
  const mapped = mapSubschemas(node, (child) => prepareForm(child, nodes));
  const { nullable, $dynamicAnchor: anchor, $dynamicRef: dynamicRef, ...rest } = mapped;

  const prepared: Schema = Object.fromEntries(
    Object.entries(rest)
      .filter(([key, value]) => isKeptKeyword(key, value))
      .map(([key, value]) => [
        key,
        key === 'type' && nullable === true ? [value, 'null'].flat() : value,
      ]),
  );

  nodes.push(prepared);

  if (nullable !== undefined && rest['type'] === undefined) {
    throw new Error('"nullable" cannot be used without "type"');
  }

  // cfworker reads neither dynamic keyword. They mean what the plain ones do, unless two parts of the
  // form share one dynamic name, and the server then checks the rest itself.
  if (typeof anchor === 'string') {
    prepared.$anchor = anchor;
  }

  if (typeof dynamicRef !== 'string') {
    return prepared;
  }

  if (prepared.$ref === undefined) {
    prepared.$ref = dynamicRef;

    return prepared;
  }

  // A part that holds both references must meet both, and cfworker reads one.
  const dynamic: Schema = { $ref: dynamicRef };

  nodes.push(dynamic);

  prepared.allOf = [...(prepared.allOf ?? []), dynamic];

  return prepared;
}

function prepareForm(form: unknown, nodes: Schema[]): Schema | boolean {
  if (typeof form === 'boolean') {
    return form;
  }

  if (!isRecord(form)) {
    throw new Error('A form must be an object or a boolean');
  }

  return prepareNode(form, nodes);
}

// A format that cfworker doesn't know is left to the server. An annotation that holds an object, which
// cfworker doesn't read, would be taken for a form by cfworker's walk.
function isKeptKeyword(key: string, value: unknown): boolean {
  if (key === 'format') {
    return typeof value === 'string' && Object.hasOwn(format, value);
  }

  return (
    typeof value !== 'object' ||
    value === null ||
    key === 'dependencies' ||
    [ignoredKeyword, schemaKeyword, schemaArrayKeyword, schemaMapKeyword].some((known) =>
      Object.hasOwn(known, key),
    )
  );
}
