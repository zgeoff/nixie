import { isRecord } from '@zgeoff/std';
import { parseSync } from 'oxc-parser';

// The actions as the script writes them, such as seedTrays.moveOut, or what the model has to change first.
export type UsedActions =
  | { readonly kind: 'read'; readonly actions: readonly string[] }
  | { readonly kind: 'refused'; readonly message: string };

interface Found {
  readonly actions: Set<string>;

  // Where nixie stands for something other than one action written in full.
  readonly unclearAt: number[];
  readonly evalAt: number[];
}

// Reads which of nixie's actions a script names, from its code alone. Each has to be written in full as
// nixie.<area>.<action>, so a script that could reach one in another way is refused, and none is missed.
export function readUsedActions(code: string): UsedActions {
  const source = `async () => {\n${code}\n};`;
  const parsed = parseSync('script.ts', source);
  const [error] = parsed.errors;

  if (error !== undefined) {
    return {
      kind: 'refused',
      message: `does not parse on line ${String(readLine(source, error.labels[0]?.start ?? 0))}: ${error.message}`,
    };
  }

  // A brace too many would put the rest of the script outside its function.
  if (parsed.program.body.length !== 1 || parsed.program.body[0]?.end !== source.length) {
    return { kind: 'refused', message: 'has a closing brace with no opening one' };
  }

  const found: Found = { actions: new Set(), unclearAt: [], evalAt: [] };

  collectUses(parsed.program, [], found);

  const [unclear] = found.unclearAt;
  const [evalAt] = found.evalAt;

  if (evalAt !== undefined) {
    return {
      kind: 'refused',
      message: `uses eval on line ${String(readLine(source, evalAt))}, which no script can. Write the code out`,
    };
  }

  return unclear === undefined
    ? { kind: 'read', actions: [...found.actions] }
    : {
        kind: 'refused',
        message: `uses nixie on line ${String(readLine(source, unclear))} in a way that hides the action. Write each one in full where you use it, as nixie.<area>.<action>(input), and give nothing else the name nixie`,
      };
}

// The script starts on the second line of what is parsed.
function readLine(source: string, at: number): number {
  return Math.max(1, source.slice(0, at).split('\n').length - 1);
}

type Node = Readonly<Record<string, unknown>>;

function collectUses(value: unknown, above: readonly Node[], found: Found): void {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectUses(item, above, found);
    }

    return;
  }

  if (!isRecord(value)) {
    return;
  }

  if (value['type'] === 'Identifier' && !isPlainName(value, above.at(-1))) {
    noteIdentifier(value, above, found);
  }

  for (const child of Object.values(value)) {
    collectUses(child, [...above, value], found);
  }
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

function noteIdentifier(node: Node, above: readonly Node[], found: Found): void {
  const at = Number(node['start']);

  if (node['name'] === 'eval') {
    found.evalAt.push(at);
  }

  if (node['name'] !== 'nixie') {
    return;
  }

  const area = above.at(-1);
  const action = above.at(-2);
  const areaName = readMember(area, node);
  const actionName = readMember(action, area);

  if (areaName === null || actionName === null) {
    found.unclearAt.push(at);
  } else {
    found.actions.add(`${areaName}.${actionName}`);
  }
}

// The name that a member expression takes from this object, or null when the code works it out.
function readMember(member: Node | undefined, object: Node | undefined): string | null {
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
