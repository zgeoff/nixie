import { isRecord } from '@zgeoff/std';
import { z } from 'zod';
import { pickTarget } from '../authoring/pick-target.ts';
import type { AnyOperation } from '../types.ts';
import { findRecordsUseIssue } from './find-records-use-issue.ts';

// What is wrong with the kinds, the pins or the secret fields an operation declares, or null.
export function findDeclaredIssue(
  feature: string,
  name: string,
  operation: AnyOperation,
): string | null {
  return (
    findRecordsUseIssue(feature, name, operation.recordsUse ?? []) ??
    findPinsIssue(name, operation) ??
    findSecretIssue(name, operation)
  );
}

function findPinsIssue(name: string, operation: AnyOperation): string | null {
  // any names no argument to check
  const pins: Readonly<Record<string, unknown>> =
    operation.pins === 'any' ? {} : (operation.pins ?? {});

  const pinned = Object.entries(pins).filter(([, pin]) => pin !== undefined);

  // Few operations pin, and the schema of each one that does is worked out as nixie starts.
  if (pinned.length === 0) {
    return null;
  }

  const schema = z.toJSONSchema(operation.input, { io: 'input', unrepresentable: 'any' });

  for (const [argument, pin] of pinned) {
    const found = collectArguments(schema, argument, schema);

    if (found.length === 0) {
      return `${name} pins ${argument}, which its input doesn't have`;
    }

    if (pin === 'first-words' && !found.every((node) => isTextNode(node, schema))) {
      return `${name} pins ${argument} by its first words, which only a text argument has`;
    }
  }

  return null;
}

// Every schema the input gives the argument, in the input itself and in each of its branches.
function collectArguments(schema: unknown, argument: string, root: unknown): readonly unknown[] {
  const node = pickTarget(schema, root);

  if (!isRecord(node)) {
    return [];
  }

  const properties = isRecord(node['properties']) ? node['properties'] : {};
  const own = Object.hasOwn(properties, argument) ? [properties[argument]] : [];

  return [
    ...own,
    ...collectBranches(node).flatMap((branch) => collectArguments(branch, argument, root)),
  ];
}

const BRANCHES = ['anyOf', 'oneOf', 'allOf'];

function collectBranches(node: Readonly<Record<string, unknown>>): readonly unknown[] {
  return BRANCHES.flatMap((keyword): readonly unknown[] => {
    const listed = node[keyword];

    return Array.isArray(listed) ? listed : [];
  });
}

// A text that may be left out as null still counts as text.
function isTextNode(schema: unknown, root: unknown): boolean {
  const node = pickTarget(schema, root);

  if (!isRecord(node)) {
    return false;
  }

  if (node['type'] === 'string') {
    return true;
  }

  const branches = collectBranches(node).filter((branch) => {
    const target = pickTarget(branch, root);

    return !isRecord(target) || target['type'] !== 'null';
  });

  return branches.length > 0 && branches.every((branch) => isTextNode(branch, root));
}

// The log leaves out a secret field by its name, so one under a name that the input or the output
// doesn't have would be kept whole.
function findSecretIssue(name: string, operation: AnyOperation): string | null {
  for (const io of ['input', 'output'] as const) {
    const fields: readonly string[] = operation.secret?.[io] ?? [];

    if (fields.length > 0) {
      const schema = z.toJSONSchema(operation[io], { io, unrepresentable: 'any' });
      const missing = fields.find((field) => collectArguments(schema, field, schema).length === 0);

      if (missing !== undefined) {
        return `${name} marks ${missing} as secret, which its ${io} doesn't have`;
      }
    }
  }

  return null;
}
