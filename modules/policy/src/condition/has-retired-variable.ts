import type { ASTNode } from '@marcbachmann/cel-js';
import { collectConditionChildren } from './collect-condition-children';

// The macros whose first argument binds a name for the body that follows it.
const bindingMacros: ReadonlySet<string> = new Set([
  'all',
  'exists',
  'exists_one',
  'map',
  'filter',
]);

// True when the condition reads the global variable `name`. A field selection such as
// `args.definition` names no variable, and a macro's bound variable of that name hides the global
// inside the macro's body.
export function hasRetiredVariable(node: ASTNode, name: string, bound = false): boolean {
  if (node.op === 'id') {
    return node.args === name && !bound;
  }

  if (node.op === 'rcall' && bindingMacros.has(node.args[0])) {
    const [, target, params] = node.args;
    const [variable, ...body] = params;
    const isBinding = variable?.op === 'id' && variable.args === name;

    return (
      hasRetiredVariable(target, name, bound) ||
      body.some((part) => hasRetiredVariable(part, name, bound || isBinding))
    );
  }

  return collectConditionChildren(node).some((child) => hasRetiredVariable(child, name, bound));
}
