import { isTestCode } from './is-test-code.js';

// A distribution is built from top to bottom, so nothing it makes is filled in afterwards. A part that
// needs one made further down names it inside a function, which nobody calls before the host runs.
export function buildAssembleOnce() {
  return {
    meta: {
      type: 'problem',
      messages: {
        late: 'A distribution is assembled once, from top to bottom, and nothing is filled in later ({{what}}). Declare the part with const, and name one made further down inside a function that states its return type.',
      },
      schema: [],
    },
    create(context) {
      if (isTestCode(context)) {
        return {};
      }

      const report = (node, what) => {
        context.report({ node, messageId: 'late', data: { what } });
      };

      const checkTarget = (node, target) => {
        if (holdsProperty(target)) {
          report(node, 'an assignment to a property');
        }
      };

      const checkLoop = (node) => {
        checkTarget(node, node.left);
      };

      return {
        VariableDeclaration: (node) => {
          if (node.kind !== 'const') {
            report(node, `a ${node.kind}`);
          }
        },
        AssignmentExpression: (node) => {
          checkTarget(node, node.left);
        },
        UpdateExpression: (node) => {
          checkTarget(node, node.argument);
        },
        ForInStatement: checkLoop,
        ForOfStatement: checkLoop,
      };
    },
  };
}

// Whether an assignment to the target writes a property, on its own or anywhere in a pattern. A gap in
// an array pattern is null.
function holdsProperty(target) {
  if (target === null || target === undefined) {
    return false;
  }

  if (target.type === 'MemberExpression') {
    return true;
  }

  const inner = [
    ...(target.elements ?? []),
    ...(target.properties ?? []).map((property) => property.value ?? property),
    target.left,
    target.argument,

    // what a type assertion such as `held.part!` wraps
    target.expression,
  ];

  return inner.some((part) => holdsProperty(part));
}
