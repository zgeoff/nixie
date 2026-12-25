import { isDeepStrictEqual } from 'node:util';
import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { buildCanonicalJSON } from './build-canonical-json.ts';
import { findFormPart } from './find-form-part.ts';
import { isTextFormat } from './is-text-format.ts';

export interface FormFault {
  // Where the value breaks the form, such as ['beds', 2].
  readonly path: readonly (string | number)[];
  readonly message: string;
}

// Each place where a value breaks a server's form. It reads every keyword that a form may keep, each on
// its own and beside any other, and goes over each part of the form once for each value under it. The
// form is one whose references end soon.
export function collectFormFaults(value: JsonValue, form: JsonObject): readonly FormFault[] {
  return collectFaults({ value, path: [] }, form, form);
}

interface Spot {
  readonly value: JsonValue;
  readonly path: FormFault['path'];
}

function collectFaults(
  spot: Spot,
  form: JsonValue | undefined,
  root: JsonObject,
): readonly FormFault[] {
  if (!isObject(form)) {
    return form === false ? [toFault(spot, 'must not be there')] : [];
  }

  return [
    ...collectValueFaults(spot, form),
    ...collectTextFaults(spot, form),
    ...collectNumberFaults(spot, form),
    ...collectListFaults(spot, form, root),
    ...collectObjectFaults(spot, form, root),
    ...collectPartFaults(spot, form, root),
  ];
}

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !isList(value);
}

function isList(value: JsonValue | undefined): value is readonly JsonValue[] {
  return Array.isArray(value);
}

function toFault(spot: Spot, message: string): FormFault {
  return { path: spot.path, message };
}

function collectValueFaults(spot: Spot, form: JsonObject): readonly FormFault[] {
  const types = form['type'] === undefined ? [] : [form['type']].flat();
  const choices = form['enum'];
  const fixed = form['const'];

  return [
    ...(types.length === 0 || types.some((type) => isOfType(spot.value, type))
      ? []
      : [toFault(spot, `must be of type ${types.join(' or ')}`)]),
    ...(!isList(choices) || choices.some((choice) => isSame(choice, spot.value))
      ? []
      : [toFault(spot, 'must be one of the values to choose from')]),
    ...(fixed === undefined || isSame(fixed, spot.value)
      ? []
      : [toFault(spot, 'must be the one value that the form takes')]),
  ];
}

function isOfType(value: JsonValue, type: JsonValue): boolean {
  if (type === 'integer') {
    return Number.isInteger(value);
  }

  if (value === null) {
    return type === 'null';
  }

  if (isList(value)) {
    return type === 'array';
  }

  return typeof value === type;
}

function isSame(left: JsonValue, right: JsonValue): boolean {
  return left === right || isDeepStrictEqual(left, right);
}

function collectTextFaults(spot: Spot, form: JsonObject): readonly FormFault[] {
  const text = spot.value;

  if (typeof text !== 'string') {
    return [];
  }

  const pattern = form['pattern'];
  const format = form['format'];

  return [
    ...collectSizeFaults(spot, form, {
      least: 'minLength',
      most: 'maxLength',
      unit: 'characters',

      // A form counts whole characters, and one outside the common range is two in a string.
      count: () => Iterator.from(text).reduce((count) => count + 1, 0),
    }),
    ...(typeof pattern !== 'string' || new RegExp(pattern, 'u').test(text)
      ? []
      : [toFault(spot, `must match the pattern ${pattern}`)]),
    ...(typeof format !== 'string' || isTextFormat(text, format)
      ? []
      : [toFault(spot, `must be written as the format ${format}`)]),
  ];
}

interface SizeRule {
  readonly least: string;
  readonly most: string;
  readonly unit: string;
  readonly count: () => number;
}

function collectSizeFaults(spot: Spot, form: JsonObject, rule: SizeRule): readonly FormFault[] {
  const least = form[rule.least];
  const most = form[rule.most];

  if (typeof least !== 'number' && typeof most !== 'number') {
    return [];
  }

  const count = rule.count();

  return [
    ...(typeof least === 'number' && count < least
      ? [toFault(spot, `must have at least ${least} ${rule.unit}`)]
      : []),
    ...(typeof most === 'number' && count > most
      ? [toFault(spot, `must have at most ${most} ${rule.unit}, and has ${count}`)]
      : []),
  ];
}

function collectNumberFaults(spot: Spot, form: JsonObject): readonly FormFault[] {
  const value = spot.value;

  if (typeof value !== 'number') {
    return [];
  }

  const least = form['minimum'];
  const most = form['maximum'];
  const above = form['exclusiveMinimum'];
  const below = form['exclusiveMaximum'];
  const step = form['multipleOf'];

  return [
    ...(typeof least === 'number' && value < least
      ? [toFault(spot, `must be ${least} or more`)]
      : []),
    ...(typeof most === 'number' && value > most ? [toFault(spot, `must be ${most} or less`)] : []),
    ...(typeof above === 'number' && value <= above
      ? [toFault(spot, `must be more than ${above}`)]
      : []),
    ...(typeof below === 'number' && value >= below
      ? [toFault(spot, `must be less than ${below}`)]
      : []),
    ...(typeof step === 'number' && !isMultiple(value, step)
      ? [toFault(spot, `must be a multiple of ${step}`)]
      : []),
  ];
}

// A step such as 0.1 has no exact number, so 0.3 leaves a small rest.
const SMALL_REST = 1.2e-7;

function isMultiple(value: number, step: number): boolean {
  const rest = Math.abs(value % step);

  return rest < SMALL_REST || Math.abs(Math.abs(step) - rest) < SMALL_REST;
}

function collectListFaults(spot: Spot, form: JsonObject, root: JsonObject): readonly FormFault[] {
  const list = spot.value;

  if (!isList(list)) {
    return [];
  }

  const items = form['items'];

  // An older form lists the forms of the first entries under items.
  const first = [form['prefixItems'], items].find((forms) => isList(forms)) ?? [];
  const rest = isList(items) ? undefined : items;

  return [
    ...collectSizeFaults(spot, form, {
      least: 'minItems',
      most: 'maxItems',
      unit: 'entries',
      count: () => list.length,
    }),
    ...(form['uniqueItems'] === true &&
    new Set(list.map((entry) => buildCanonicalJSON(entry))).size < list.length
      ? [toFault(spot, 'must not have the same entry twice')]
      : []),
    ...list.flatMap((entry, index) => {
      const entryForm = index < first.length ? first[index] : rest;

      return collectFaults({ value: entry, path: [...spot.path, index] }, entryForm, root);
    }),
  ];
}

function collectObjectFaults(spot: Spot, form: JsonObject, root: JsonObject): readonly FormFault[] {
  const fields = spot.value;

  if (!isObject(fields)) {
    return [];
  }

  const named = isObject(form['properties']) ? form['properties'] : {};
  const required = isList(form['required']) ? form['required'] : [];

  return [
    ...collectSizeFaults(spot, form, {
      least: 'minProperties',
      most: 'maxProperties',
      unit: 'fields',
      count: () => Object.keys(fields).length,
    }),
    ...required.flatMap((name) =>
      typeof name !== 'string' || Object.hasOwn(fields, name)
        ? []
        : [toFault(spot, `must have the field ${name}`)],
    ),
    ...Object.entries(fields).flatMap(([name, value]) => {
      const fieldForm = Object.hasOwn(named, name) ? named[name] : form['additionalProperties'];

      return collectFaults({ value, path: [...spot.path, name] }, fieldForm, root);
    }),
  ];
}

// A reference and each choice count beside whatever else the form says.
function collectPartFaults(spot: Spot, form: JsonObject, root: JsonObject): readonly FormFault[] {
  const ref = form['$ref'];
  const all = form['allOf'];
  const any = form['anyOf'];
  const one = form['oneOf'];

  // It stops at the count that settles the answer, because one choice can take long on a long list.
  const countFitting = (choices: readonly JsonValue[], enough: number) =>
    Iterator.from(choices)
      .filter((choice) => collectFaults(spot, choice, root).length === 0)
      .take(enough)
      .toArray().length;

  return [
    ...(typeof ref === 'string' ? collectFaults(spot, findFormPart(root, ref), root) : []),
    ...(isList(all) ? all.flatMap((part) => collectFaults(spot, part, root)) : []),
    ...(isList(any) && countFitting(any, 1) === 0
      ? [toFault(spot, 'must fit one of the choices of the form')]
      : []),
    ...(isList(one) && countFitting(one, 2) !== 1
      ? [toFault(spot, 'must fit exactly one of the choices of the form')]
      : []),
  ];
}
