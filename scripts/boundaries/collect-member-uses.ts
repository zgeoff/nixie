import { isRecord } from '@zgeoff/std';
import type { MemberUses } from './types.ts';

interface FoundUses {
  readonly read: Set<string>;
  readonly set: Set<string>;
}

// The members that the code reads and sets. Code that only passes a member on under its own name, as
// `{ limit: options.limit }` does, neither reads it nor sets it.
export function collectMemberUses(programs: readonly unknown[]): MemberUses {
  const uses: FoundUses = { read: new Set(), set: new Set() };

  for (const program of programs) {
    collectUses(program, uses);
  }

  return uses;
}

function collectUses(node: unknown, uses: FoundUses): void {
  if (Array.isArray(node)) {
    for (const child of node) {
      collectUses(child, uses);
    }

    return;
  }

  if (!isRecord(node)) {
    return;
  }

  const type = node['type'];

  if (type === 'ObjectExpression') {
    collectObjectUses(node, uses);

    return;
  }

  if (type === 'ObjectPattern') {
    addNames(
      uses.read,
      pickProperties(node).map((property) => pickKey(property)),
    );
  } else if (type === 'MemberExpression') {
    addNames(uses.read, [pickMember(node)]);
  } else if (type === 'BinaryExpression' && node['operator'] === 'in') {
    addNames(uses.read, [pickLiteral(node['left'])]);
  } else if (type === 'MethodDefinition' || type === 'PropertyDefinition') {
    addNames(uses.set, [pickKey(node)]);
  } else if (type === 'UpdateExpression' || type === 'AssignmentExpression') {
    const target = pickNode(node, 'left') ?? pickNode(node, 'argument');

    if (target?.['type'] === 'MemberExpression') {
      addNames(uses.set, [pickMember(target)]);

      // Any other operator reads the old value too.
      if (node['operator'] === '=') {
        collectUses(target['object'], uses);
        collectUses(node['right'], uses);

        return;
      }
    }
  }

  collectUses(Object.values(node), uses);
}

function collectObjectUses(node: Readonly<Record<string, unknown>>, uses: FoundUses): void {
  for (const property of pickList(node['properties'])) {
    const key = isRecord(property) && property['type'] === 'Property' ? pickKey(property) : null;

    if (!isRecord(property) || key === null) {
      collectUses(property, uses);
      continue;
    }

    const value = pickNode(property, 'value');
    const passed = value?.['type'] === 'ChainExpression' ? pickNode(value, 'expression') : value;

    if (passed?.['type'] === 'MemberExpression' && pickMember(passed) === key) {
      collectUses(passed['object'], uses);
    } else {
      uses.set.add(key);

      collectUses(value, uses);
    }
  }
}

function pickList(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

function pickKey(node: Readonly<Record<string, unknown>>): string | null {
  return pickName(node['key'], node['computed'] === true);
}

function pickName(node: unknown, isComputed: boolean): string | null {
  const name = isRecord(node) && node['type'] === 'Identifier' ? node['name'] : undefined;

  return !isComputed && typeof name === 'string' ? name : pickLiteral(node);
}

function pickLiteral(node: unknown): string | null {
  const value = isRecord(node) && node['type'] === 'Literal' ? node['value'] : undefined;

  return typeof value === 'string' ? value : null;
}

function pickNode(node: Readonly<Record<string, unknown>>, key: string) {
  const child = node[key];

  return isRecord(child) ? child : null;
}

function pickMember(node: Readonly<Record<string, unknown>>): string | null {
  return pickName(node['property'], node['computed'] === true);
}

function addNames(names: Set<string>, found: readonly (string | null)[]): void {
  for (const name of found) {
    if (name !== null) {
      names.add(name);
    }
  }
}

function pickProperties(node: Readonly<Record<string, unknown>>) {
  return pickList(node['properties'])
    .filter((property) => isRecord(property))
    .filter((property) => property['type'] === 'Property');
}
