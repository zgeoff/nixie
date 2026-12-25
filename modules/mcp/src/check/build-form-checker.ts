import { dereference, validate } from '@cfworker/json-schema';
import type { OutputUnit, Schema } from '@cfworker/json-schema';
import type { JsonObject, JsonValue } from '@heynixie/kernel';
import { buildPreparedForm } from './build-prepared-form.ts';
import { buildRuleText } from './build-rule-text.ts';
import { collectRuleErrors } from './collect-rule-errors.ts';
import { collectSchemaNames } from './collect-schema-names.ts';
import { decodePointerSegment } from './decode-pointer-segment.ts';
import { findRuleSchema } from './find-rule-schema.ts';
import { findSize } from './find-size.ts';
import { findUnresolvedRef } from './find-unresolved-ref.ts';
import { isQuickCheck } from './is-quick-check.ts';
import { isQuickForm } from './is-quick-form.ts';
import { toFaultPath } from './to-fault-path.ts';
import type { FormNodes } from './types.ts';
import { wrapEntryParts } from './wrap-entry-parts.ts';

interface FormFault {
  // Where the value breaks the form, such as ['beds', 2].
  readonly path: readonly (string | number)[];
  readonly message: string;
}

export interface FormChecker {
  // It stops at the first fault.
  readonly isFitting: (value: JsonValue) => boolean;

  // Each fault of the value. It repeats no text of the value, and no key that only the value names,
  // other than a number.
  readonly collectFaults: (value: JsonValue) => readonly FormFault[];
}

// Checks values against a server's form, or null for a form that can't work, such as one that refers to
// a part it lacks or to itself with nothing in between.
export function buildFormChecker(form: JsonObject): FormChecker | null {
  const checked = buildCheckedForm(form);

  if (checked === null) {
    return null;
  }

  const names = collectSchemaNames(form);

  return {
    isFitting: (value) => {
      // It gives no reason, so it checks against a form of its own that keeps few errors.
      const short = buildCheckedForm(form);

      wrapEntryParts(short?.nodes ?? []);

      return short !== null && checkValue(short, value, true)?.valid === true;
    },
    collectFaults: (value) => {
      const result = checkValue(checked, value, false);

      return result === null
        ? [{ path: [], message: 'is too large or too deep to check' }]
        : collectRuleErrors(result.errors).map((error) => toFault(error, value, checked, names));
    },
  };
}

interface CheckedForm extends FormNodes {
  // cfworker takes no readonly one.
  readonly lookup: Record<string, Schema | boolean>;
}

function buildCheckedForm(form: JsonObject): CheckedForm | null {
  // cfworker throws on an address that is none, and on one that two parts share.
  try {
    const prepared = buildPreparedForm(form);

    const checked = {
      root: prepared.schema,
      nodes: prepared.nodes,
      lookup: dereference(prepared.schema),
    };

    const isWorking =
      findUnresolvedRef(checked.nodes, checked.lookup) === null && isQuickForm(checked);

    return isWorking ? checked : null;
  } catch {
    return null;
  }
}

// A check of this many steps ends within a few seconds. An answer as large as nixie reads takes about 1
// million against an ordinary form.
const MAX_STEPS = 10_000_000;

// Null for a value that takes too long to check, and for one so deep that the check runs out of room
// on the stack.
function checkValue(
  form: CheckedForm,
  value: JsonValue,
  isShort: boolean,
): ReturnType<typeof validate> | null {
  try {
    return isQuickCheck(form, value, MAX_STEPS)
      ? validate(value, form.root, '2020-12', form.lookup, isShort)
      : null;
  } catch {
    return null;
  }
}

function toFault(
  error: OutputUnit,
  value: JsonValue,
  form: CheckedForm,
  names: ReadonlySet<string>,
): FormFault {
  const segments = error.instanceLocation
    .replace(/^#/u, '')
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => decodePointerSegment(segment));

  const context = {
    size: findSize(value, segments),
    schema: findRuleSchema(form.root, form.lookup, error.keywordLocation),
  };

  return { path: toFaultPath(segments, names), message: buildRuleText(error, context) };
}
