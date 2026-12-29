import { isOneOf, isRecord } from '@zgeoff/std';
import { parseSync } from 'oxc-parser';
import type { FunctionPath } from '../to-function-path.ts';
import type { UsedFunction, UsedFunctions } from '../types.ts';

type Node = Readonly<Record<string, unknown>>;

interface Reference {
  readonly node: Node;
  readonly above: readonly Node[];
}

// A script that nests deep enough crashes the process that parses it, so only a process of its
// own may run this on what a model wrote.
export function pickUsedFunctions(code: string): UsedFunctions {
  const header = 'async (nixie) => {\n';
  const source = `${header}${code}\n};`;
  const parsed = parseSync('script.ts', source, { showSemanticErrors: true });
  const [error] = parsed.errors;

  if (error !== undefined) {
    const label = error.labels.find((one) => one.start >= header.length);
    const line = getLine(source, label?.start ?? 0);

    return { kind: 'refused', message: `does not parse on line ${String(line)}: ${error.message}` };
  }

  // A brace too many would put the rest of the script outside its function.
  if (parsed.program.body.length !== 1 || parsed.program.body[0]?.end !== source.length) {
    return { kind: 'refused', message: 'has a closing brace with no opening one' };
  }

  const references = new Map<string, Reference[]>();

  collectReferences(parsed.program, [], references);

  const evalUse = references.get('eval')?.[0];

  if (evalUse !== undefined) {
    return {
      kind: 'refused',
      message: `uses eval on line ${String(getLine(source, Number(evalUse.node['start'])))}. Write the code out in its place`,
    };
  }

  const uses = collectUses(references).toSorted((left, right) => left.at - right.at);

  const functions = new Map<string, UsedFunction>();

  for (const use of uses) {
    const line = getLine(source, use.at);

    if (use.kind === 'unclear') {
      return {
        kind: 'refused',
        message: `works out the name of a tool on line ${String(line)} while it runs, so nixie can't list its tools first. Write the name out, such as nixie.beds.read`,
      };
    }

    const key = `${use.area}.${use.name}`;

    if (!functions.has(key)) {
      functions.set(key, { area: use.area, name: use.name, line });
    }
  }

  return { kind: 'found', functions: [...functions.values()] };
}

function getLine(source: string, at: number): number {
  return Math.max(1, source.slice(0, at).split('\n').length - 1);
}

function collectReferences(
  value: unknown,
  above: readonly Node[],
  references: Map<string, Reference[]>,
): void {
  if (Array.isArray(value)) {
    for (const child of value) {
      collectReferences(child, above, references);
    }

    return;
  }

  if (!isRecord(value)) {
    return;
  }

  const name = value['name'];

  if (
    value['type'] === 'Identifier' &&
    typeof name === 'string' &&
    !isPlainName(value, above.at(-1))
  ) {
    const named = references.get(name) ?? [];

    named.push({ node: value, above });
    references.set(name, named);
  }

  const parents = [...above, value];

  for (const child of Object.values(value)) {
    collectReferences(child, parents, references);
  }
}

function isPlainName(node: Node, parent: Node | undefined): boolean {
  return (
    parent?.['computed'] !== true && (parent?.['property'] === node || parent?.['key'] === node)
  );
}

interface Alias {
  readonly name: string;
  readonly area: string | null;
  readonly scope: Node | null;
}

type Use =
  | ({ readonly kind: 'function'; readonly at: number } & FunctionPath)
  | { readonly kind: 'unclear'; readonly at: number };

interface Uses {
  readonly aliases: Map<string, Alias>;
  readonly scopes: ReadonlyMap<Node, Node>;
  readonly found: Use[];
}

function collectUses(references: ReadonlyMap<string, readonly Reference[]>): Use[] {
  const scopes = collectBindingScopes(references);
  const uses: Uses = { aliases: new Map(), scopes, found: [] };

  addAlias(uses, { name: 'nixie', area: null, scope: null });

  // A map visits entries appended during iteration. Each name and area in a scope is visited once,
  // even when the script declares aliases out of order or aliases refer back to one another.
  for (const alias of uses.aliases.values()) {
    const named = references.get(alias.name) ?? [];

    const bindings = new Set(named.flatMap((reference) => scopes.get(reference.node) ?? []));

    for (const reference of named) {
      const scope = reference.above.findLast(
        (node, index) =>
          bindings.has(node) &&
          (node['type'] !== 'SwitchStatement' ||
            reference.above[index + 1]?.['type'] === 'SwitchCase'),
      );

      if (!scopes.has(reference.node) && (alias.scope === null || scope === alias.scope)) {
        collectPath(reference, alias.area, Number(reference.node['start']), uses);
      }
    }
  }

  return uses.found;
}

function collectBindingScopes(
  references: ReadonlyMap<string, readonly Reference[]>,
): ReadonlyMap<Node, Node> {
  const scopes = new Map<Node, Node>();

  for (const named of references.values()) {
    for (const reference of named) {
      const owner = pickBindingOwner(reference.node, reference.above);

      if (owner !== undefined) {
        const scope = pickBindingScope(reference, owner);

        if (scope !== undefined) {
          scopes.set(reference.node, scope);
        }
      }
    }
  }

  return scopes;
}

function pickBindingOwner(node: Node, above: readonly Node[]): Node | undefined {
  const parent = above.at(-1);

  if (parent === undefined) {
    return undefined;
  }

  if (
    parent['id'] === node ||
    parent['param'] === node ||
    (Array.isArray(parent['params']) && parent['params'].includes(node))
  ) {
    return parent;
  }

  const isPattern =
    (parent['type'] === 'AssignmentPattern' && parent['left'] === node) ||
    (parent['type'] === 'RestElement' && parent['argument'] === node) ||
    parent['type'] === 'ArrayPattern' ||
    parent['type'] === 'ObjectPattern' ||
    (parent['type'] === 'Property' &&
      parent['value'] === node &&
      above.at(-2)?.['type'] === 'ObjectPattern');

  return isPattern ? pickBindingOwner(parent, above.slice(0, -1)) : undefined;
}

const BLOCK_SCOPES = [
  'BlockStatement',
  'CatchClause',
  'ForInStatement',
  'ForOfStatement',
  'ForStatement',
  'SwitchStatement',
] as const;

function pickBindingScope(reference: Reference, owner: Node): Node | undefined {
  const kind = String(owner['type']);

  if (
    kind === 'CatchClause' ||
    kind === 'ClassExpression' ||
    (isFunctionScope(kind) && (kind !== 'FunctionDeclaration' || owner['id'] !== reference.node))
  ) {
    return owner;
  }

  const above = reference.above.slice(0, reference.above.indexOf(owner));
  const isVar = kind === 'VariableDeclarator' && above.at(-1)?.['kind'] === 'var';

  const scope = above.findLast((node) => {
    const type = String(node['type']);

    return (
      type === 'Program' ||
      type === 'StaticBlock' ||
      isFunctionScope(type) ||
      (!isVar && isOneOf(type, BLOCK_SCOPES))
    );
  });

  const body = scope?.['body'];

  return isVar && isFunctionScope(String(scope?.['type'])) && isRecord(body) ? body : scope;
}

function isFunctionScope(type: string): boolean {
  return (
    type === 'FunctionDeclaration' ||
    type === 'FunctionExpression' ||
    type === 'ArrowFunctionExpression'
  );
}

function addAlias(uses: Uses, alias: Alias): void {
  uses.aliases.set(JSON.stringify([alias.name, alias.area, alias.scope?.['start']]), alias);
}

function collectPath(reference: Reference, area: string | null, at: number, uses: Uses): void {
  const node = reference.node;
  const above = reference.above;
  const parent = above.at(-1);

  if (parent?.['type'] === 'MemberExpression' && parent['object'] === node) {
    const name = pickStaticName(parent['property'], parent['computed'] === true);

    if (name === null) {
      uses.found.push({ kind: 'unclear', at });
    } else if (area === null) {
      collectPath({ node: parent, above: above.slice(0, -1) }, name, at, uses);
    } else {
      uses.found.push({ kind: 'function', area, name, at });
    }

    return;
  }

  if (parent !== undefined && isWrappedExpression(parent, node)) {
    collectPath({ node: parent, above: above.slice(0, -1) }, area, at, uses);

    return;
  }

  if (parent?.['type'] === 'VariableDeclarator' && parent['init'] === node) {
    collectBindings(parent['id'], area, at, uses);

    return;
  }

  uses.found.push({ kind: 'unclear', at });
}

function pickStaticName(node: unknown, computed: boolean): string | null {
  if (!isRecord(node)) {
    return null;
  }

  if (!computed && typeof node['name'] === 'string') {
    return node['name'];
  }

  if (node['type'] === 'Literal' && typeof node['value'] === 'string') {
    return node['value'];
  }

  const quasis = node['quasis'];

  if (node['type'] === 'TemplateLiteral' && Array.isArray(quasis) && quasis.length === 1) {
    const quasi: unknown = quasis[0];

    if (
      isRecord(quasi) &&
      isRecord(quasi['value']) &&
      typeof quasi['value']['cooked'] === 'string'
    ) {
      return quasi['value']['cooked'];
    }
  }

  return null;
}

function isWrappedExpression(parent: Node, node: Node): boolean {
  return (
    parent['expression'] === node &&
    (parent['type'] === 'ParenthesizedExpression' ||
      parent['type'] === 'ChainExpression' ||
      parent['type'] === 'TSAsExpression' ||
      parent['type'] === 'TSTypeAssertion' ||
      parent['type'] === 'TSNonNullExpression' ||
      parent['type'] === 'TSSatisfiesExpression')
  );
}

function collectBindings(pattern: unknown, area: string | null, at: number, uses: Uses): void {
  if (
    isRecord(pattern) &&
    pattern['type'] === 'Identifier' &&
    typeof pattern['name'] === 'string'
  ) {
    const scope = uses.scopes.get(pattern);

    if (scope !== undefined) {
      addAlias(uses, { name: pattern['name'], area, scope });
    }

    return;
  }

  if (isRecord(pattern) && pattern['type'] === 'AssignmentPattern') {
    collectBindings(pattern['left'], area, at, uses);

    return;
  }

  if (
    !isRecord(pattern) ||
    pattern['type'] !== 'ObjectPattern' ||
    !Array.isArray(pattern['properties'])
  ) {
    uses.found.push({ kind: 'unclear', at });

    return;
  }

  for (const property of pattern['properties']) {
    if (!isRecord(property)) {
      continue;
    }

    const propertyAt = Number(property['start']);
    const name = pickStaticName(property['key'], property['computed'] === true);

    if (name === null) {
      uses.found.push({ kind: 'unclear', at: propertyAt });
    } else if (area === null) {
      collectBindings(property['value'], name, propertyAt, uses);
    } else {
      uses.found.push({ kind: 'function', area, name, at: propertyAt });
    }
  }
}
