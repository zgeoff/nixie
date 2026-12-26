import type { ASTNode } from '@marcbachmann/cel-js';
import { collectConditionChildren } from './collect-condition-children.ts';
import { comparedOperandFunctionName, listReceiverFunctionName } from './constants.ts';

// Passes each macro receiver through a function that refuses a map at run time, and each operand of
// `==`, `!=` and `in` through one that counts the values the comparison visits. The ranges nest.
export function wrapRunOperands(text: string, ast: ASTNode): string {
  return collectWraps(ast)
    .flatMap((wrap) => [
      { position: wrap.end, end: wrap.end, text: ')' },
      { position: wrap.start, end: wrap.end, text: `${wrap.name}(` },
    ])
    .toSorted(
      (first, second) =>
        second.position - first.position ||
        Number(first.text === ')') - Number(second.text === ')') ||
        first.end - second.end,
    )
    .reduce(
      (wrapped, insertion) =>
        `${wrapped.slice(0, insertion.position)}${insertion.text}${wrapped.slice(insertion.position)}`,
      text,
    );
}

interface Wrap {
  readonly name: string;
  readonly start: number;
  readonly end: number;
}

const comparisonOperators = new Set(['==', '!=', 'in']);

function collectWraps(node: ASTNode): Wrap[] {
  const own: Wrap[] = [];

  if (node.op === 'rcall' && (node.args[0] === 'exists' || node.args[0] === 'all')) {
    own.push({ name: listReceiverFunctionName, start: node.args[1].start, end: node.args[1].end });
  }

  if (comparisonOperators.has(node.op)) {
    for (const operand of collectConditionChildren(node)) {
      if (operand.op !== 'value') {
        own.push({ name: comparedOperandFunctionName, start: operand.start, end: operand.end });
      }
    }
  }

  return [...own, ...collectConditionChildren(node).flatMap((child) => collectWraps(child))];
}
