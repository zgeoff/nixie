import type { ASTNode } from '@marcbachmann/cel-js';
import { match } from 'ts-pattern';
import type { TimePart } from './types.ts';

// Where a node sits in a macro. The receiver is read once, so it may read any input but holds no
// macro. The predicate runs once for each element, so it may read only its element.
type Scope = { readonly element: string | null } | null;

// The library can't drop a built-in from an environment, so this walk is the only gate on the
// subset. It returns the first construct outside the subset, or null.
export function pickRefusedConstruct(node: ASTNode, scope: Scope = null): string | null {
  return match(node)
    .with({ op: 'value' }, (literal) => pickRefusedLiteral(literal.args))
    .with({ op: 'id' }, (id) => pickRefusedName(id.args, scope))
    .with({ op: '.' }, (select) => pickRefusedConstruct(select.args[0], scope))
    .with({ op: '[]' }, (index) => pickFirstRefusal(index.args, scope))
    .with({ op: 'list' }, (list) =>
      list.args.every((element) => isLiteralNode(element)) ? null : 'a list of non-literals',
    )
    .with({ op: '&&' }, { op: '||' }, (logic) => pickFirstRefusal(logic.args, scope))
    .with({ op: '!_' }, (negation) => pickRefusedConstruct(negation.args, scope))
    .with({ op: '-_' }, (minus) => (isLiteralNode(minus) ? null : 'arithmetic'))
    .with(
      { op: '==' },
      { op: '!=' },
      { op: '<' },
      { op: '<=' },
      { op: '>' },
      { op: '>=' },
      { op: 'in' },
      (comparison) => pickFirstRefusal(comparison.args, scope),
    )
    .with({ op: 'call' }, (call) =>
      call.args[0] === 'size' || call.args[0] === 'has'
        ? pickFirstRefusal(call.args[1], scope)
        : `${call.args[0]}()`,
    )
    .with({ op: 'rcall' }, (call) => pickRefusedMethod(call.args, scope))
    .with({ op: '+' }, { op: '-' }, { op: '*' }, { op: '/' }, { op: '%' }, () => 'arithmetic')
    .with({ op: '?:' }, () => '?:')
    .with({ op: 'map' }, () => 'a map literal')
    .with({ op: '.?' }, { op: '[?]' }, () => 'an optional type')
    .exhaustive();
}

function pickRefusedLiteral(value: unknown): string | null {
  if (value === null) {
    return 'null';
  }

  if (typeof value === 'object') {
    return value instanceof Uint8Array ? 'bytes' : 'uint';
  }

  return null;
}

function pickRefusedName(name: unknown, scope: Scope): string | null {
  return scope !== null && scope.element !== null && name !== scope.element
    ? 'a loop body that reads more than its element'
    : null;
}

function pickFirstRefusal(nodes: readonly ASTNode[], scope: Scope): string | null {
  for (const node of nodes) {
    const refused = pickRefusedConstruct(node, scope);

    if (refused !== null) {
      return refused;
    }
  }

  return null;
}

// A literal is a bool, an int, a double or a string, a negative number, or a list of them
function isLiteralNode(node: ASTNode): boolean {
  return match(node)
    .with({ op: 'value' }, (literal) => pickRefusedLiteral(literal.args) === null)
    .with(
      { op: '-_' },
      (minus) =>
        minus.args.op === 'value' &&
        (typeof minus.args.args === 'bigint' || typeof minus.args.args === 'number'),
    )
    .with({ op: 'list' }, (list) => list.args.every((element) => isLiteralNode(element)))
    .otherwise(() => false);
}

type MethodArgs = readonly [string, ASTNode, ASTNode[]];

const textMethods: ReadonlySet<string> = new Set([
  'startsWith',
  'endsWith',
  'contains',
  'lowerAscii',
]);

export const timeMethods: Readonly<Record<string, TimePart>> = {
  getHours: 'hour',
  getMinutes: 'minute',
  getDayOfWeek: 'weekday',
  getDate: 'day',
  getMonth: 'month',
  getFullYear: 'year',
};

function pickRefusedMethod(args: MethodArgs, scope: Scope): string | null {
  const [name, target, params] = args;

  if (name === 'exists' || name === 'all') {
    return scope === null ? pickRefusedMacro(target, params) : 'a macro inside a macro';
  }

  if (name === 'size' || textMethods.has(name)) {
    return pickFirstRefusal([target, ...params], scope);
  }

  if (name in timeMethods) {
    return pickRefusedTimeMethod(name, target, params, scope);
  }

  return `${name}()`;
}

function pickRefusedMacro(target: ASTNode, params: readonly ASTNode[]): string | null {
  const [, predicate] = params;

  // The receiver is read once, outside the loop, so a macro in it is as nested as one in the
  // predicate. A map receiver loops over its keys, which the list cap does not bound.
  if (target.op === 'id' && target.args === 'args') {
    return 'a macro over a map';
  }

  const [variable] = params;
  const element = variable?.op === 'id' && typeof variable.args === 'string' ? variable.args : null;

  return (
    pickRefusedConstruct(target, { element: null }) ??
    (predicate ? pickRefusedConstruct(predicate, { element }) : null)
  );
}

function pickRefusedTimeMethod(
  name: string,
  target: ASTNode,
  params: readonly ASTNode[],
  scope: Scope,
): string | null {
  const [zone] = params;

  if (zone === undefined) {
    return pickRefusedConstruct(target, scope);
  }

  if (params.length !== 1 || zone.op !== 'value' || typeof zone.args !== 'string') {
    return `${name}() with a zone that is not a string`;
  }

  return isZoneKnown(zone.args)
    ? pickRefusedConstruct(target, scope)
    : `${name}() with an unknown zone`;
}

function isZoneKnown(zone: string): boolean {
  try {
    const format = new Intl.DateTimeFormat('en-US', { timeZone: zone });

    return format.resolvedOptions().timeZone.length > 0;
  } catch {
    return false;
  }
}
