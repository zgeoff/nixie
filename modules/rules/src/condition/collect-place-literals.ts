import type { ASTNode } from '@marcbachmann/cel-js';
import { collectConditionChildren } from './collect-condition-children.ts';
import { comparedOperandFunctionName } from './constants.ts';
import { timeMethods } from './pick-refused-construct.ts';

export interface TextLiteral {
  readonly node: ASTNode;
  readonly text: string;
}

// The texts that a condition compares with the destinations, in the order it writes them.
export function collectPlaceLiterals(node: ASTNode, isPlace = false): readonly TextLiteral[] {
  const isBesidePlaces = isPlace || (!isJoin(node) && isReadingPlaces(node));
  const own = isPlace && node.op === 'value' && typeof node.args === 'string' ? [node.args] : [];

  return [
    ...own.map((text) => ({ node, text })),
    ...collectComparedChildren(node).flatMap((child) =>
      collectPlaceLiterals(child, isBesidePlaces),
    ),
  ];
}

// What joins one comparison to another, so a literal on one side says nothing of the other.
const JOINS: ReadonlySet<string> = new Set(['&&', '||', '!_', '?:']);
const EQUALS: ReadonlySet<string> = new Set(['==', '!=']);

// An equals joins two answers of yes or no in the same way when a side of it is one.
function isJoin(node: ASTNode): boolean {
  return (
    JOINS.has(node.op) ||
    (EQUALS.has(node.op) && collectConditionChildren(node).some((child) => isAnswer(child)))
  );
}

const COMPARISONS: ReadonlySet<string> = new Set([...EQUALS, '<', '<=', '>', '>=', 'in']);

const CHECKS: ReadonlySet<unknown> = new Set([
  'startsWith',
  'endsWith',
  'contains',
  'matches',
  'exists',
  'exists_one',
  'all',
]);

// Whether the node says yes or no by the shape of its text. The text that runs wraps each side of a
// comparison in a count, which says what the side in it says.
function isAnswer(node: ASTNode): boolean {
  if (node.op === 'call' && node.args[0] === comparedOperandFunctionName) {
    return node.args[1].some((operand) => isAnswer(operand));
  }

  return (
    JOINS.has(node.op) ||
    COMPARISONS.has(node.op) ||
    (node.op === 'rcall' && CHECKS.has(node.args[0]))
  );
}

function isReadingPlaces(node: ASTNode): boolean {
  return (
    (node.op === 'id' && node.args === 'destinations') ||
    collectConditionChildren(node).some((child) => isReadingPlaces(child))
  );
}

// The children without the text that names a field, such as args["to"], or a time zone.
function collectComparedChildren(node: ASTNode): readonly ASTNode[] {
  if (node.op === '[]') {
    return [node.args[0]];
  }

  return node.op === 'rcall' && node.args[0] in timeMethods
    ? [node.args[1]]
    : collectConditionChildren(node);
}
