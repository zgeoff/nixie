import type { ASTNode } from '@marcbachmann/cel-js';
import { collectConditionChildren } from './collect-condition-children.ts';
import { boundedLowerAsciiName, localFunctionNames, zonedFunctionNames } from './constants.ts';
import { timeMethods } from './pick-refused-construct.ts';

// Points each timestamp method with a zone at the function of the same part that reads the zone
// alone, one without a zone at the function that reads the configured zone, and lowerAscii at the one that stops a text from growing past the limit. It runs after
// the subset walk and the view, which both read the library's names.
export function rewriteHostMethods(node: ASTNode): void {
  if (node.op === 'rcall') {
    const [name] = node.args;
    const part = timeMethods[name];

    if (part !== undefined) {
      const names = node.args[2].length === 0 ? localFunctionNames : zonedFunctionNames;

      Reflect.set(node.args, 0, names[part]);
    } else if (name === 'lowerAscii') {
      Reflect.set(node.args, 0, boundedLowerAsciiName);
    }
  }

  for (const child of collectConditionChildren(node)) {
    rewriteHostMethods(child);
  }
}
