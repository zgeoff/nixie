import type { ASTNode } from '@marcbachmann/cel-js';
import { normalizeAddress } from '../match/normalize-address.ts';
import { collectConditionChildren } from './collect-condition-children.ts';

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
const LITERALS: ReadonlySet<string> = new Set(['value', 'list', '+']);

// An equals between two comparisons joins them, and one with a literal beside it is itself a comparison.
function isJoin(node: ASTNode): boolean {
  return (
    JOINS.has(node.op) ||
    (EQUALS.has(node.op) && !collectConditionChildren(node).some((child) => LITERALS.has(child.op)))
  );
}

function isReadingPlaces(node: ASTNode): boolean {
  return (
    (node.op === 'id' && node.args === 'destinations') ||
    collectConditionChildren(node).some((child) => isReadingPlaces(child))
  );
}
