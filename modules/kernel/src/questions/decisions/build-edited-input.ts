import type { JsonObject, JsonValue } from '../../core-tier/types.ts';
import type { Description, Edit, Issue } from '../../types.ts';

export type EditedInput =
  | { readonly kind: 'edited'; readonly input: JsonValue }
  | { readonly kind: 'invalid-edit'; readonly issues: readonly Issue[] };

// Each edit must name a path the description marked editable, at most once, inside the input as it
// stands. An edited field takes out each input it clears, unless that input is edited too. The
// operation's schema judges the values afterwards. The stored input is never changed.
export function buildEditedInput(
  input: JsonValue,
  description: Description,
  edits: readonly Edit[],
): EditedInput {
  const fieldEdits = description.fields.flatMap((field) =>
    'edit' in field && field.edit !== undefined ? [field.edit] : [],
  );

  const editable = fieldEdits.map((edit) => buildPathKey(edit.path));
  const issues = collectEditIssues(input, editable, edits);

  if (issues.length > 0) {
    return { kind: 'invalid-edit', issues };
  }

  const edited = new Set(edits.map((edit) => buildPathKey(edit.path)));

  const cleared = fieldEdits
    .filter((edit) => edited.has(buildPathKey(edit.path)))
    .flatMap((edit) => edit.clears ?? [])
    .filter((path) => !edited.has(buildPathKey(path)));

  const changed = edits.reduce<JsonValue>(
    (current, edit) => buildWithValueAt(current, edit.path, edit.value),
    input,
  );

  return {
    kind: 'edited',
    input: cleared.reduce<JsonValue>((current, path) => buildWithoutAt(current, path), changed),
  };
}

type Path = readonly (string | number)[];

function buildPathKey(path: Path): string {
  return JSON.stringify(path);
}

function collectEditIssues(
  input: JsonValue,
  editable: readonly string[],
  edits: readonly Edit[],
): Issue[] {
  const seen = new Set<string>();

  return edits.flatMap((edit) => {
    const key = buildPathKey(edit.path);

    if (!editable.includes(key)) {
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
