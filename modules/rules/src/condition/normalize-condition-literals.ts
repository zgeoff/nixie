import type { ASTNode } from '@marcbachmann/cel-js';
import { normalizeAddressPart } from '../match/normalize-address-part.ts';
import { normalizeAddress } from '../match/normalize-address.ts';
import { collectConditionChildren } from './collect-condition-children.ts';
import { collectPlaceLiterals } from './collect-place-literals.ts';

// The parser decodes each escape in a string literal, so a literal takes its one form here, after the
// decoding: NFC, to compare equal to the NFC text of the call, and for an address that is compared with
// the destinations, the form that those are in.
export function normalizeConditionLiterals(node: ASTNode): void {
  composeLiterals(node);

  for (const literal of collectPlaceLiterals(node)) {
    if (literal.text.includes('@')) {
      const normalize = literal.isCut ? normalizeAddressPart : normalizeAddress;

      Reflect.set(literal.node, 'args', normalize(literal.text));
    }
  }
}

function composeLiterals(node: ASTNode): void {
  if (node.op === 'value' && typeof node.args === 'string') {
    Reflect.set(node, 'args', node.args.normalize('NFC'));
  }

  for (const child of collectConditionChildren(node)) {
    composeLiterals(child);
  }
}
