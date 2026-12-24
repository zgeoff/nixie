import { isBuiltin } from 'node:module';
import { isGlobal, pickName, pickPropertyName } from './is-global.js';
import { isTestCode } from './is-test-code.js';
import { holdsPath, pickRepoPath } from './pick-repo-path.js';

// What Bun offers that opens nothing. A name that is not here is refused, so a new one is too.
const pureBunNames = new Set([
  'JSONC',
  'deepEquals',
  'escapeHTML',
  'hash',
  'inspect',
  'stringWidth',
  'version',
]);

const openingGlobals = new Set(['EventSource', 'WebSocket', 'Worker', 'fetch']);
const openingProcessNames = new Set(['binding', 'dlopen', 'getBuiltinModule', 'loadEnvFile']);

// What each global hands out that opens something, for one that is taken apart.
const openingParts = [
  ['process', openingProcessNames],
  ['globalThis', openingGlobals],
];

// An app wires packages and opens nothing itself: each file, socket and process belongs to an
// adapter, or to the entry point that passes it in. Test code is exempt.
export function buildOpenInEntry() {
  return {
    meta: {
      type: 'problem',
      messages: {
        opened:
          "An app opens no file, socket or process outside its entry point (`{{what}}`). Move the work into the adapter that owns it, or open it in the app's src/main.ts and pass it in as a value.",
      },
      schema: [
        {
          type: 'object',
          properties: { allow: { type: 'array', items: { type: 'string' } } },
          additionalProperties: false,
        },
      ],
    },
    create(context) {
      const file = pickRepoPath(context);

      if (
        isTestCode(context) ||
        (context.options[0]?.allow ?? []).some((place) => holdsPath(place, file))
      ) {
        return {};
      }

      const report = (node, what) => {
        context.report({ node, messageId: 'opened', data: { what } });
      };

      const checkSource = (node, source) => {
        if (source !== null && isOpeningModule(source)) {
          report(node, source);
        }
      };

      // A module named only as nixie runs could be any.
      const checkCalled = (node, asked) => {
        const source = asked === undefined ? null : pickText(asked);

        if (source === null) {
          report(node, 'a module named by an expression');
        } else {
          checkSource(node, source);
        }
      };

      // A global that opens something, passed on or kept under another name.
      const checkValue = (node) => {
        if (
          node?.type === 'Identifier' &&
          (openingGlobals.has(node.name) || node.name === 'require')
        ) {
          report(node, node.name);
        }
      };

      return {
        ImportDeclaration: (node) => {
          if (!isTypeOnly(node, node.importKind, 'importKind') && !isPureOfBun(node)) {
            checkSource(node, node.source.value);
          }
        },
        ExportNamedDeclaration: (node) => {
          if (node.source !== null && !isTypeOnly(node, node.exportKind, 'exportKind')) {
            checkSource(node, node.source.value);
          }
        },
        ExportAllDeclaration: (node) => {
          if (node.exportKind !== 'type') {
            checkSource(node, node.source.value);
          }
        },
        ImportExpression: (node) => {
          checkCalled(node, node.source);
        },
        TSImportEqualsDeclaration: (node) => {
          if (
            node.importKind !== 'type' &&
            node.moduleReference.type === 'TSExternalModuleReference'
          ) {
            checkSource(node, node.moduleReference.expression.value);
          }
        },
        MemberExpression: (node) => {
          const name = pickPropertyName(node);

          if (isGlobal(node.object, 'Bun') && !pureBunNames.has(name)) {
            report(node, `Bun.${name ?? '[…]'}`);
          } else if (isGlobal(node.object, 'process') && openingProcessNames.has(name)) {
            report(node, `process.${name}`);
          } else if (
            node.object.type === 'Identifier' &&
            node.object.name === 'globalThis' &&
            openingGlobals.has(name)
          ) {
            report(node, name);
          }
        },

        // Bun taken apart, or kept under another name, hides which part of it is used.
        VariableDeclarator: (node) => {
          if (node.init === null) {
            return;
          }

          if (isGlobal(node.init, 'Bun')) {
            report(node, 'Bun');
          }

          for (const [owner, names] of openingParts) {
            if (isGlobal(node.init, owner)) {
              for (const name of pickTakenNames(node.id).filter((taken) => names.has(taken))) {
                report(node, name);
              }
            }
          }

          checkValue(node.init);
        },
        Property: (node) => {
          if (node.parent?.type !== 'ObjectPattern') {
            checkValue(node.value);
          }
        },
        CallExpression: (node) => {
          if (node.callee.type === 'Identifier' && node.callee.name === 'require') {
            checkCalled(node, node.arguments[0]);
          }

          if (node.callee.type === 'Identifier' && openingGlobals.has(node.callee.name)) {
            report(node, node.callee.name);
          }

          for (const value of node.arguments) {
            checkValue(value);
          }
        },
        NewExpression: (node) => {
          for (const value of [node.callee, ...node.arguments]) {
            checkValue(value);
          }
        },
      };
    },
  };
}

// The modules of the runtime that open nothing. Any other one is refused, so a new one is too.
const pureModules = new Set([
  'assert',
  'async_hooks',
  'buffer',
  'crypto',
  'events',
  'os',
  'path',
  'path/posix',
  'path/win32',
  'perf_hooks',
  'querystring',
  'stream',
  'string_decoder',
  'timers',
  'timers/promises',
  'url',
  'util',
  'util/types',
  'zlib',
]);

function isOpeningModule(source) {
  const isRuntimes = /^(?:node|bun):/u.test(source) || source === 'bun' || isBuiltin(source);

  return isRuntimes && !pureModules.has(source.replace(/^node:/u, ''));
}

// The words of a string that holds no expression, or null.
function pickText(node) {
  if (node.type === 'Literal' && typeof node.value === 'string') {
    return node.value;
  }

  return node.type === 'TemplateLiteral' && node.expressions.length === 0
    ? node.quasis[0].value.cooked
    : null;
}

// Whether an import or an export names types alone, by its own mark or by one on each name.
function isTypeOnly(node, kind, kindKey) {
  return (
    kind === 'type' ||
    (node.specifiers.length > 0 &&
      node.specifiers.every((specifier) => specifier[kindKey] === 'type'))
  );
}

function isPureOfBun(node) {
  return (
    node.source.value === 'bun' &&
    node.specifiers.length > 0 &&
    node.specifiers.every(
      (specifier) =>
        specifier.importKind === 'type' ||
        (specifier.type === 'ImportSpecifier' && pureBunNames.has(pickName(specifier.imported))),
    )
  );
}

// The names that a pattern takes out of an object, or none for a plain name.
function pickTakenNames(pattern) {
  return pattern.type === 'ObjectPattern'
    ? pattern.properties.flatMap((property) =>
        property.type === 'Property' && !property.computed ? [pickName(property.key)] : [],
      )
    : [];
}
