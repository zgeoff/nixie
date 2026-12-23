import { readdirSync } from 'node:fs';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// nixie's own lint rules for the boundaries that no shared rule holds.
const nixiePlugin = {
  meta: { name: 'nixie' },
  rules: {
    'no-v1-names': buildNoV1Names(),
    'no-lib-state': buildNoLibState(),
    'choose-in-start': buildChooseInStart(),
    'open-in-entry': buildOpenInEntry(),
  },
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

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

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

function pickRepoPath(context) {
  return relative(repoRoot, context.physicalFilename ?? context.filename)
    .split(sep)
    .join('/');
}

// a place ending in / holds every file under that folder; any other place names one file
function holdsPath(place, file) {
  return place.endsWith('/') ? file.startsWith(place) : file === place;
}

function isAdapter(source) {
  return adapterNames.some((name) => source === name || source.startsWith(`${name}/`));
}

function pickName(node) {
  if (node.type === 'Identifier') {
    return node.name;
  }

  return node.type === 'Literal' ? node.value : null;
}

// the property a member expression names, or null when a variable picks it
function pickPropertyName(node) {
  return node.computed && node.property.type !== 'Literal' ? null : pickName(node.property);
}

// The global under its own name, or as a property of globalThis.
function isGlobal(node, name) {
  if (node.type === 'Identifier') {
    return node.name === name;
  }

  return (
    node.type === 'MemberExpression' &&
    node.object.type === 'Identifier' &&
    node.object.name === 'globalThis' &&
    pickPropertyName(node) === name
  );
}

// The modules that open a file, a socket, a process or a thread.
const openingModules = new Set([
  'bun',
  'bun:ffi',
  'bun:sqlite',
  'child_process',
  'cluster',
  'dgram',
  'dns',
  'dns/promises',
  'fs',
  'fs/promises',
  'http',
  'http2',
  'https',
  'net',
  'tls',
  'worker_threads',
]);

// What Bun offers that opens nothing. A name that is not here is refused, so a new one is too.
const pureBunNames = new Set(['JSONC', 'deepEquals', 'escapeHTML', 'hash', 'inspect', 'version']);
const openingGlobals = new Set(['EventSource', 'WebSocket', 'Worker', 'fetch']);

// An app wires packages and opens nothing itself: each file, socket and process belongs to an
// adapter, or to the entry point that passes it in. Test code is exempt.
function buildOpenInEntry() {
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
        if (typeof source === 'string' && openingModules.has(source.replace(/^node:/u, ''))) {
          report(node, source);
        }
      };

      return {
        ImportDeclaration: (node) => {
          const isTypeOnly =
            node.importKind === 'type' ||
            (node.specifiers.length > 0 &&
              node.specifiers.every((specifier) => specifier.importKind === 'type'));

          if (!isTypeOnly) {
            checkSource(node, node.source.value);
          }
        },
        ExportNamedDeclaration: (node) => {
          if (node.exportKind !== 'type') {
            checkSource(node, node.source?.value);
          }
        },
        ExportAllDeclaration: (node) => {
          if (node.exportKind !== 'type') {
            checkSource(node, node.source.value);
          }
        },
        ImportExpression: (node) => {
          if (node.source.type === 'Literal') {
            checkSource(node, node.source.value);
          }
        },
        MemberExpression: (node) => {
          const name = pickPropertyName(node);

          if (isGlobal(node.object, 'Bun') && !pureBunNames.has(name)) {
            report(node, `Bun.${name ?? '[…]'}`);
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
          if (node.init !== null && isGlobal(node.init, 'Bun')) {
            report(node, 'Bun');
          }
        },
        CallExpression: (node) => {
          if (node.callee.type === 'Identifier' && node.callee.name === 'fetch') {
            report(node, 'fetch');
          }
        },
        NewExpression: (node) => {
          if (node.callee.type === 'Identifier' && openingGlobals.has(node.callee.name)) {
            report(node, node.callee.name);
          }
        },
      };
    },
  };
}
