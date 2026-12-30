import type { ASTNode } from '@marcbachmann/cel-js';
import { collectConditionChildren } from './collect-condition-children.ts';
import { localFunctionNames, zonedFunctionNames } from './constants.ts';
import { timeMethods } from './pick-refused-construct.ts';

// Points each timestamp method with a zone at the function of the same part that reads the zone
// alone, and one without a zone at the function that reads the configured zone. It runs after the
// subset walk and the view, which both read the library's names.
export function rewriteHostMethods(node: ASTNode): void {
  if (node.op === 'rcall') {
    const [name] = node.args;
    const part = timeMethods[name];

    if (part !== undefined) {
      const names = node.args[2].length === 0 ? localFunctionNames : zonedFunctionNames;

      Reflect.set(node.args, 0, names[part]);
    }
  }

  for (const child of collectConditionChildren(node)) {
    rewriteHostMethods(child);
  }
}
