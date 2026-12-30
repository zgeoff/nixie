import { pickPropertyName } from './is-global.js';
import { isTestCode } from './is-test-code.js';

// A query keeps its data when a later read fails, but it is no longer a success. A component drawn
// only on success goes away then, with what somebody typed in it. Test code is exempt.
export function buildKeepForms() {
  return {
    meta: {
      type: 'problem',
      messages: {
        dropped:
          'This component goes away when a later read fails, with what somebody typed in it. Draw it while `data` holds a value, as in `read.data === undefined ? null : <Form />`.',
      },
      schema: [],
    },
    create(context) {
      if (isTestCode(context)) {
        return {};
      }

      return {
        ConditionalExpression: (node) => {
          if (readsSuccess(node.test) && holdsComponent(node.consequent)) {
            context.report({ node, messageId: 'dropped' });
          }
        },
      };
    },
  };
}

function readsSuccess(node) {
  if (node.type === 'LogicalExpression') {
    return [node.left, node.right].some((side) => readsSuccess(side));
  }

  return node.type === 'MemberExpression' && pickPropertyName(node) === 'isSuccess';
}

// Looks through every node inside, because a list draws its rows from a callback.
function holdsComponent(value) {
  if (Array.isArray(value)) {
    return value.some((child) => holdsComponent(child));
  }

  if (typeof value?.type !== 'string') {
    return false;
  }

  if (value.type === 'JSXOpeningElement' && isComponentName(value.name)) {
    return true;
  }

  return Object.entries(value).some(([key, child]) => key !== 'parent' && holdsComponent(child));
}

function isComponentName(name) {
  return name.type !== 'JSXIdentifier' || /^[A-Z]/u.test(name.name);
}
