import type { ASTNode } from '@marcbachmann/cel-js';
import { collectConditionChildren } from './collect-condition-children.ts';
import { listReceiverFunctionName } from './constants.ts';

// Passes each macro receiver through a function that refuses a map at run time. No macro sits inside
// another, so the ranges never nest, and wrapping the last one first keeps the earlier ones in place.
export function wrapMacroReceivers(text: string, ast: ASTNode): string {
  return collectReceivers(ast)
    .toSorted((first, second) => second.start - first.start)
    .reduce(
      (wrapped, receiver) =>
        `${wrapped.slice(0, receiver.start)}${listReceiverFunctionName}(${wrapped.slice(receiver.start, receiver.end)})${wrapped.slice(receiver.end)}`,
      text,
    );
}

function collectReceivers(node: ASTNode): ASTNode[] {
  return node.op === 'rcall' && (node.args[0] === 'exists' || node.args[0] === 'all')
    ? [node.args[1]]
    : collectConditionChildren(node).flatMap((child) => collectReceivers(child));
}
