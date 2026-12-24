import { toCanonicalJSON } from '../../act/to-canonical-json.ts';
import type { JsonObject, JsonValue } from '../../core-tier/types.ts';
import type { Description, Edit, Issue, UserEdit } from '../../types.ts';

export type EditedInput =
  | {
      readonly kind: 'edited';
      readonly input: JsonValue;

      // What the edits changed, each under its line's label. A field that an edit cleared isn't one.
      readonly changes: readonly UserEdit[];
    }
  | { readonly kind: 'invalid-edit'; readonly issues: readonly Issue[] };

// Each edit must name a path the description marked editable, at most once, inside the input. One
// equal to what is there changes nothing, and any other takes out each input its field clears that
// has no edit of its own. The operation's schema judges the values afterwards.
export function buildEditedInput(
  input: JsonValue,
  description: Description,
  edits: readonly Edit[],
): EditedInput {
  const editable = new Map(
    description.fields.flatMap((field) =>
      'edit' in field && field.edit !== undefined
        ? [[buildPathKey(field.edit.path), { field, edit: field.edit }] as const]
        : [],
    ),
  );

  const issues = collectEditIssues(input, editable, edits);

  if (issues.length > 0) {
    return { kind: 'invalid-edit', issues };
  }

  const changing = edits.filter((edit) => !hasValueAt(input, edit.path, edit.value));

  const named = new Set(edits.map((edit) => buildPathKey(edit.path)));

  const cleared = changing
    .flatMap((edit) => editable.get(buildPathKey(edit.path))?.edit.clears ?? [])
    .filter((path) => !named.has(buildPathKey(path)));

  const changed = changing.reduce<JsonValue>(
    (current, edit) => buildWithValueAt(current, edit.path, edit.value),
    input,
  );

  const changes = changing.flatMap((edit): UserEdit[] => {
    const field = editable.get(buildPathKey(edit.path))?.field;

    return field === undefined
      ? []
      : [
          {
            path: edit.path,
            label: field.label,
            value: edit.value,
            ...(field.isPrivate === true ? { isPrivate: true } : {}),
          },
        ];
  });

  return {
    kind: 'edited',
    input: cleared.reduce<JsonValue>((current, path) => buildWithoutAt(current, path), changed),
    changes,
  };
}

type Path = readonly (string | number)[];

function buildPathKey(path: Path): string {
  return JSON.stringify(path);
}

function collectEditIssues(
  input: JsonValue,
  editable: ReadonlyMap<string, unknown>,
  edits: readonly Edit[],
): Issue[] {
  const seen = new Set<string>();

  return edits.flatMap((edit) => {
    const key = buildPathKey(edit.path);

    if (!editable.has(key)) {
      return [{ path: edit.path, message: 'this field can not be edited' }];
    }

    if (seen.has(key)) {
      return [{ path: edit.path, message: 'this field is edited more than once' }];
    }

    seen.add(key);

    return hasParentAt(input, edit.path)
      ? []
      : [{ path: edit.path, message: 'this field is not in the input' }];
  });
}

function hasParentAt(input: JsonValue, path: Path): boolean {
  const [head, ...rest] = path;

  if (head === undefined) {
    return false;
  }

  if (rest.length === 0) {
    return isJsonArray(input)
      ? typeof head === 'number' && head < input.length
      : isJsonObject(input) && typeof head === 'string';
  }

  const child = pickChild(input, head);

  return child !== undefined && hasParentAt(child, rest);
}

function isJsonArray(value: JsonValue): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function isJsonObject(value: JsonValue): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function pickChild(input: JsonValue, key: string | number): JsonValue | undefined {
  if (isJsonArray(input)) {
    return typeof key === 'number' ? input[key] : undefined;
  }

  return isJsonObject(input) && typeof key === 'string' && Object.hasOwn(input, key)
    ? input[key]
    : undefined;
}

function hasValueAt(input: JsonValue, path: Path, value: JsonValue): boolean {
  const current = path.reduce<JsonValue | undefined>(
    (parent, key) => (parent === undefined ? undefined : pickChild(parent, key)),
    input,
  );

  return current !== undefined && toCanonicalJSON(current) === toCanonicalJSON(value);
}

function buildWithValueAt(input: JsonValue, path: Path, value: JsonValue): JsonValue {
  const [head, ...rest] = path;

  if (head === undefined) {
    return value;
  }

  const child = pickChild(input, head);

  const next =
    rest.length === 0 || child === undefined ? value : buildWithValueAt(child, rest, value);

  if (isJsonArray(input)) {
    return input.map((entry, index) => (index === head ? next : entry));
  }

  return { ...(isJsonObject(input) ? input : {}), [head]: next };
}

// Takes the field out, so an optional input reads as never given. A list keeps its entries, since
// taking one out would move the rest.
function buildWithoutAt(input: JsonValue, path: Path): JsonValue {
  const [head, ...rest] = path;

  if (head === undefined || !isJsonObject(input)) {
    return input;
  }

  if (rest.length === 0) {
    return Object.fromEntries(Object.entries(input).filter(([name]) => name !== head));
  }

  const child = pickChild(input, head);

  return child === undefined ? input : { ...input, [head]: buildWithoutAt(child, rest) };
}
