import { isRecord } from '@zgeoff/std';
import { parseSync } from 'oxc-parser';
import type { FunctionPath } from '../to-function-path.ts';
import type { UsedFunction, UsedFunctions } from '../types.ts';

// Finds which of nixie's functions a script calls, and refuses one that could reach a function in any
// way but nixie.<area>.<name>(input), so none is missed. A script that nests deep enough crashes the
// process that parses it, so only a process of its own may run this on what a model wrote.
export function pickUsedFunctions(code: string): UsedFunctions {
  const source = `async () => {\n${code}\n};`;
  const parsed = parseSync('script.ts', source);
  const [error] = parsed.errors;

  if (error !== undefined) {
    const line = getLine(source, error.labels[0]?.start ?? 0);

    return { kind: 'refused', message: `does not parse on line ${String(line)}: ${error.message}` };
  }

  // A brace too many would put the rest of the script outside its function.
  if (parsed.program.body.length !== 1 || parsed.program.body[0]?.end !== source.length) {
    return { kind: 'refused', message: 'has a closing brace with no opening one' };
  }

  const uses = collectUses(parsed.program, []);
  const evalUse = uses.find((use) => use.kind === 'eval');
  const unclear = uses.find((use) => use.kind === 'unclear');

  if (evalUse !== undefined) {
    return {
      kind: 'refused',
      message: `uses eval on line ${String(getLine(source, evalUse.at))}. Write the code out in its place`,
    };
  }

  if (unclear !== undefined) {
    return {
      kind: 'refused',
      message: `uses nixie on line ${String(getLine(source, unclear.at))} other than to call a function. Call each one in full where you need it, as nixie.<area>.<name>(input), and give nothing else the name nixie`,
    };
  }

  const functions = new Map<string, UsedFunction>();

  for (const use of uses) {
    if (use.kind === 'call' && !functions.has(`${use.area}.${use.name}`)) {
      functions.set(`${use.area}.${use.name}`, {
        area: use.area,
        name: use.name,
        line: getLine(source, use.at),
      });
    }
  }

  return { kind: 'found', functions: [...functions.values()] };
}

// The script starts on the second line of what is parsed.
function getLine(source: string, at: number): number {
  return Math.max(1, source.slice(0, at).split('\n').length - 1);
}

type Node = Readonly<Record<string, unknown>>;

type Use =
  | ({ readonly kind: 'call'; readonly at: number } & FunctionPath)
  | { readonly kind: 'eval' | 'unclear'; readonly at: number };

function collectUses(value: unknown, above: readonly Node[]): readonly Use[] {
  if (Array.isArray(value)) {
    return value.flatMap((item: unknown) => collectUses(item, above));
  }

  if (!isRecord(value)) {
    return [];
  }

  const own =
    value['type'] === 'Identifier' && !isPlainName(value, above.at(-1)) ? toUses(value, above) : [];

  return [
    ...own,
    ...Object.values(value).flatMap((child) => collectUses(child, [...above, value])),
  ];
}

// Whether the word only names a field or a method, as in { nixie: 1 } and letter.nixie.
function isPlainName(node: Node, parent: Node | undefined): boolean {
  if (parent === undefined || parent['computed'] === true || parent['shorthand'] === true) {
    return false;
  }

  return parent['type'] === 'MemberExpression'
    ? parent['property'] === node
    : parent['key'] === node;
}

function toUses(node: Node, above: readonly Node[]): readonly Use[] {
  const at = Number(node['start']);

  if (node['name'] === 'eval') {
    return [{ kind: 'eval', at }];
  }

  if (node['name'] !== 'nixie') {
    return [];
  }

  const areaNode = above.at(-1);
  const nameNode = above.at(-2);
  const call = above.at(-3);
  const area = pickMemberName(areaNode, node);
  const name = pickMemberName(nameNode, areaNode);
  const isCalled = call?.['type'] === 'CallExpression' && call['callee'] === nameNode;

  return area === null || name === null || !isCalled
    ? [{ kind: 'unclear', at }]
    : [{ kind: 'call', at, area, name }];
}

// The name that a member expression takes from this object, or null when the code works it out.
function pickMemberName(member: Node | undefined, object: Node | undefined): string | null {
  if (member?.['type'] !== 'MemberExpression' || member['object'] !== object) {
    return null;
  }

  const property = member['property'];

  if (!isRecord(property)) {
    return null;
  }

  const name = member['computed'] === true ? property['value'] : property['name'];

  return typeof name === 'string' ? name : null;
}
