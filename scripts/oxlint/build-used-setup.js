import { pickName, pickPropertyName } from './is-global.js';

// A test file reads each member that its setupTest returns. The rule goes by names, so it misses a
// member whose name the file uses for something else, and skips a file that passes the whole result to
// code it imports.
export function buildUsedSetup() {
  return {
    meta: {
      type: 'problem',
      messages: {
        unused:
          'No test in this file reads `{{name}}`, which setupTest returns. Remove it, and what only it needs.',
      },
      schema: [],
    },
    create(context) {
      const members = new Map();
      const results = new Set();
      const read = new Set();
      const imported = new Set();
      const passed = [];
      let isInSetup = false;

      return {
        ImportDeclaration: (node) => {
          for (const specifier of node.specifiers) {
            imported.add(specifier.local.name);
          }
        },
        FunctionDeclaration: (node) => {
          if (node.id?.name === 'setupTest') {
            isInSetup = true;

            for (const member of pickReturnedMembers(node.body?.body ?? [])) {
              members.set(pickName(member.key), member);
            }
          }
        },
        'FunctionDeclaration:exit': (node) => {
          if (node.id?.name === 'setupTest') {
            isInSetup = false;
          }
        },
        VariableDeclarator: (node) => {
          if (isSetupCall(node.init) && node.id.type === 'Identifier') {
            results.add(node.id.name);
          }
        },
        MemberExpression: (node) => {
          read.add(pickPropertyName(node));
        },
        ObjectPattern: (node) => {
          for (const property of node.properties) {
            if (property.type === 'Property') {
              read.add(pickName(property.key));
            }
          }
        },

        // A table of tests can name the member that each row reads.
        Literal: (node) => {
          read.add(node.value);
        },
        CallExpression: (node) => {
          if (!isInSetup && imported.has(pickRootName(node.callee))) {
            passed.push(...node.arguments);
          }
        },
        SpreadElement: (node) => {
          if (!isInSetup) {
            passed.push(node.argument);
          }
        },
        'Program:exit': () => {
          if (passed.some((value) => results.has(value.name) || isSetupCall(value))) {
            return;
          }

          for (const [name, node] of members) {
            if (!read.has(name)) {
              context.report({ node, messageId: 'unused', data: { name } });
            }
          }
        },
      };
    },
  };
}

// The members of an object that the function returns, straight or through a variable.
function pickReturnedMembers(statements) {
  const objects = new Map(
    statements
      .filter((statement) => statement.type === 'VariableDeclaration')
      .flatMap((statement) => statement.declarations)
      .map((declarator) => [declarator.id.name, pickValue(declarator.init)]),
  );

  return statements
    .filter((statement) => statement.type === 'ReturnStatement')
    .map((statement) => objects.get(statement.argument?.name) ?? pickValue(statement.argument))
    .filter((returned) => returned?.type === 'ObjectExpression')
    .flatMap((returned) => returned.properties)
    .filter((property) => property.type === 'Property' && !property.computed);
}

// The value inside a type assertion, such as `{ shed: 1 } as const`.
function pickValue(node) {
  return node?.type === 'TSAsExpression' || node?.type === 'TSSatisfiesExpression'
    ? pickValue(node.expression)
    : node;
}

function isSetupCall(node) {
  const call = node?.type === 'AwaitExpression' ? node.argument : node;

  return (
    call?.type === 'CallExpression' &&
    call.callee.type === 'Identifier' &&
    call.callee.name === 'setupTest'
  );
}

// The name that a call starts from, such as shed in shed.open().
function pickRootName(callee) {
  return callee.type === 'MemberExpression' ? pickRootName(callee.object) : callee.name;
}
