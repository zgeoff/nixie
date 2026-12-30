import { pickPropertyName } from './is-global.js';

// A query keeps its data when a later read fails, but it is no longer a success. A component drawn
// only on success goes away then, with what somebody typed in it.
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
      return {
        ConditionalExpression: (node) => {
          if (isSuccessCheck(node.test) && hasComponent(node.consequent)) {
            context.report({ node, messageId: 'dropped' });
          }
        },
      };
    },
  };
}

function isSuccessCheck(node) {
  if (node.type === 'LogicalExpression' && node.operator === '&&') {
    return [node.left, node.right].some((side) => isSuccessCheck(side));
  }

  return node.type === 'MemberExpression' && pickPropertyName(node) === 'isSuccess';
}

// Looks through every node inside, because a list draws its rows from a callback.
function hasComponent(value) {
  if (Array.isArray(value)) {
    return value.some((child) => hasComponent(child));
  }

  if (typeof value?.type !== 'string') {
    return false;
  }

  if (value.type === 'JSXOpeningElement' && isComponentName(value.name)) {
    return true;
  }

  return Object.entries(value).some(([key, child]) => key !== 'parent' && hasComponent(child));
}

function isComponentName(name) {
  return name.type !== 'JSXIdentifier' || /^[A-Z]/u.test(name.name);
}
