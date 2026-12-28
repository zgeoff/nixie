import { readdirSync } from 'node:fs';
import { buildAssembleOnce } from './build-assemble-once.js';
import { buildDeclaredNames } from './build-declared-names.js';
import { buildOpenInEntry } from './build-open-in-entry.js';
import { isGlobal, pickName, pickPropertyName } from './is-global.js';
import { isTestCode } from './is-test-code.js';
import { holdsPath, pickRepoPath } from './pick-repo-path.js';

// nixie's own lint rules for the boundaries that no shared rule holds.
const nixiePlugin = {
  meta: { name: 'nixie' },
  rules: {
    'no-lib-state': buildNoLibState(),
    'choose-in-start': buildChooseInStart(),
    'open-in-entry': buildOpenInEntry(),
    'assemble-once': buildAssembleOnce(),
    'declared-names': buildDeclaredNames(),
  },
};

export default nixiePlugin;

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

// every package in adapters/, by its package name, which follows its folder
const adapterNames = readdirSync(new URL('../../adapters', import.meta.url), {
  withFileTypes: true,
})
  .filter((entry) => entry.isDirectory())
  .map((entry) => `@heynixie/${entry.name}`);

// The distribution chooses each adapter, the clock and the ID source in start/ or a process entry
// file, and passes each in as a value, so a test can hand in a fake. Test code is exempt.
function buildChooseInStart() {
  return {
    meta: {
      type: 'problem',
      messages: {
        chosen:
          'Only the files that start a distribution, or a process entry file, choose {{what}}. Choose it there, such as in apps/nixie/src/start/, and pass it in as a value.',
      },
      schema: [
        {
          type: 'object',
          properties: {
            allow: { type: 'array', items: { type: 'string' } },
            ignore: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  files: { type: 'array', items: { type: 'string' } },
                  movedBy: { type: 'string' },
                },
                required: ['files', 'movedBy'],
                additionalProperties: false,
              },
            },
          },
          additionalProperties: false,
        },
      ],
    },
    create(context) {
      const options = context.options[0] ?? {};
      const file = pickRepoPath(context);
      const ignored = (options.ignore ?? []).flatMap((entry) => entry.files);

      if (
        isTestCode(context) ||
        [...(options.allow ?? []), ...ignored].some((place) => holdsPath(place, file))
      ) {
        return {};
      }

      const report = (node, what) => {
        context.report({ node, messageId: 'chosen', data: { what } });
      };

      const checkSource = (node, source) => {
        if (typeof source === 'string' && isAdapter(source)) {
          report(node, `an adapter (\`${source}\`)`);
        }
      };

      return {
        ImportDeclaration: (node) => {
          if (node.importKind === 'type') {
            return;
          }

          const values = node.specifiers.filter((specifier) => specifier.importKind !== 'type');

          if (node.specifiers.length === 0 || values.length > 0) {
            checkSource(node, node.source.value);
          }

          for (const specifier of values) {
            if (
              specifier.type === 'ImportSpecifier' &&
              pickName(specifier.imported) === 'systemClock'
            ) {
              report(specifier, 'the clock (`systemClock`)');
            }
          }
        },
        ExportNamedDeclaration: (node) => {
          if (node.source === null || node.source === undefined || node.exportKind === 'type') {
            return;
          }

          checkSource(node, node.source.value);

          for (const specifier of node.specifiers) {
            if (specifier.exportKind !== 'type' && pickName(specifier.local) === 'systemClock') {
              report(specifier, 'the clock (`systemClock`)');
            }
          }
        },
        ExportAllDeclaration: (node) => {
          if (node.exportKind === 'type') {
            return;
          }

          checkSource(node, node.source.value);

          // every name of the package, the clock among them
          if (node.source.value === '@zgeoff/std') {
            report(node, 'the clock (`systemClock`)');
          }
        },
        ImportExpression: (node) => {
          if (node.source.type === 'Literal') {
            checkSource(node, node.source.value);
          }
        },
        MemberExpression: (node) => {
          if (pickPropertyName(node) === 'randomUUID' && isGlobal(node.object, 'crypto')) {
            report(node, 'the ID source (`crypto.randomUUID()`)');
          }
        },
      };
    },
  };
}

function isAdapter(source) {
  return adapterNames.some((name) => source === name || source.startsWith(`${name}/`));
}
