// nixie's own lint rules for the boundaries that no shared rule holds. turbo.heavy.test.ts proves
// each one refuses a real violation.
const nixiePlugin = {
  meta: { name: 'nixie' },
  rules: { 'no-v1-names': buildNoV1Names(), 'no-lib-state': buildNoLibState() },
};

export default nixiePlugin;

// v2 is unaware of v1: everything that knows v1 lives in migration/. Comments and tests may say
// where a behaviour came from, so the rule reads the identifiers and strings of product code only.
function buildNoV1Names() {
  return {
    meta: {
      type: 'problem',
      messages: {
        banned:
          'v2 names no v1 concept outside migration/ (found `{{text}}`). Move the v1 knowledge into migration/, where the import converts it once, or name the thing by what it is in v2.',
      },
      schema: [],
    },
    create(context) {
      if (isTestCode(context)) {
        return {};
      }

      const check = (node, text) => {
        if (holdsV1Word(text)) {
          context.report({ node, messageId: 'banned', data: { text: text.slice(0, 60) } });
        }
      };

      return {
        Identifier: (node) => {
          check(node, node.name);
        },
        PrivateIdentifier: (node) => {
          check(node, node.name);
        },
        JSXIdentifier: (node) => {
          check(node, node.name);
        },
        Literal: (node) => {
          if (typeof node.value === 'string') {
            check(node, node.value);
          }
        },
        TemplateElement: (node) => {
          check(node, node.value.cooked ?? node.value.raw);
        },
      };
    },
  };
}

const testFile = /[._](?:test|spec)\.[jt]sx?$/u;

// test files and test helpers, which no production code reaches
function isTestCode(context) {
  const filename = context.physicalFilename ?? context.filename;

  return testFile.test(filename) || filename.split(/[\\/]/u).includes('test-utils');
}

// A migration package's name or folder, such as @heynixie/v1-import, points into migration/. A
// version segment of an outside API's path, such as /v1/messages, is not nixie's v1.
const migrationName = /(?:@heynixie\/|migration\/)v1-[a-z-]+/gu;

function holdsV1Word(text) {
  const plain = text.replaceAll(migrationName, ' ').replaceAll(/\/v1(?=\/|$)/gu, '/');

  return splitWords(plain).some((word) => word.toLowerCase() === 'v1');
}

function splitWords(text) {
  return text
    .replaceAll(/(?<before>[a-z0-9])(?<after>[A-Z])/gu, '$<before> $<after>')
    .replaceAll(/(?<before>[A-Z]+)(?<after>[A-Z][a-z])/gu, '$<before> $<after>')
    .split(/[^A-Za-z0-9]+/u)
    .filter((word) => word !== '');
}

const registryTypes = new Set(['Map', 'Set', 'WeakMap', 'WeakSet']);

// A lib is pure code below everything that uses it: a module-level let, var, Map or Set, and a
// *-schema.ts file each belong in the module that owns the state. Test code is exempt.
function buildNoLibState() {
  return {
    meta: {
      type: 'problem',
      messages: {
        mutable:
          'A lib holds no module-level state (`{{kind}} {{name}}`). Keep the state in the module or adapter that owns it, and pass it in.',
        registry:
          'A lib holds no registry (`{{name}} = new {{type}}()` at module level). Keep the registry in the module that owns it, and pass it in.',
        schema:
          'A lib holds no table schema (`{{file}}`). Put a schema and its tables in the module that owns them.',
      },
      schema: [],
    },
    create(context) {
      if (isTestCode(context)) {
        return {};
      }

      const file = (context.physicalFilename ?? context.filename).split(/[\\/]/u).at(-1) ?? '';

      return {
        Program(program) {
          if (file.endsWith('-schema.ts')) {
            context.report({ node: program, messageId: 'schema', data: { file } });
          }

          for (const statement of program.body) {
            const declaration =
              statement.type === 'ExportNamedDeclaration' ? statement.declaration : statement;

            if (declaration?.type === 'VariableDeclaration') {
              reportDeclaration(context, declaration);
            }
          }
        },
      };
    },
  };
}

function reportDeclaration(context, declaration) {
  for (const declarator of declaration.declarations) {
    const name = declarator.id.type === 'Identifier' ? declarator.id.name : 'a pattern';

    if (declaration.kind === 'let' || declaration.kind === 'var') {
      context.report({
        node: declarator,
        messageId: 'mutable',
        data: { kind: declaration.kind, name },
      });
    } else if (
      declarator.init?.type === 'NewExpression' &&
      declarator.init.callee.type === 'Identifier' &&
      registryTypes.has(declarator.init.callee.name)
    ) {
      context.report({
        node: declarator,
        messageId: 'registry',
        data: { name, type: declarator.init.callee.name },
      });
    }
  }
}
