import type { ASTNode } from '@marcbachmann/cel-js';
import { normalizeAddress } from '../match/normalize-address.ts';
import { collectConditionChildren } from './collect-condition-children.ts';
import { comparedOperandFunctionName } from './constants.ts';

// The parser decodes each escape in a string literal, so a literal takes its one form here, after the
// decoding: NFC, to compare equal to the NFC text of the call, and for an address that is compared with
// the destinations, the form that those are in.
export function normalizeConditionLiterals(node: ASTNode, isPlace = false): void {
  const isBesidePlaces = isPlace || (!isJoin(node) && isReadingPlaces(node));

  if (node.op === 'value' && typeof node.args === 'string') {
    const text = node.args.normalize('NFC');
    const compared = isPlace && text.includes('@') ? normalizeAddress(text) : text;

    Reflect.set(node, 'args', compared);
  }

  for (const child of collectConditionChildren(node)) {
    normalizeConditionLiterals(child, isBesidePlaces);
  }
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
