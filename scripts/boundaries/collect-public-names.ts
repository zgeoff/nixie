import { join } from 'node:path';
import { isRecord } from '@zgeoff/std';
import type { ExportsMapEntry, SourceModule } from './types.ts';

type SourceModules = ReadonlyMap<string, SourceModule>;

interface PublicNamesOptions {
  // such as @heynixie/kernel
  readonly packageName: string;

  readonly entries: readonly ExportsMapEntry[];

  // each file that the entries reach, by its path
  readonly modules: SourceModules;

  // the types whose members stay out, each as its file and its name
  readonly closedTypes: ReadonlySet<string>;
}

// Returns one line per name that an entry exports, such as "@heynixie/kernel WriteTx", and one per
// member of each type that those names reach, such as "@heynixie/kernel WriteTx.hold", sorted.
export function collectPublicNames(options: PublicNamesOptions): string[] {
  const exported = options.entries.flatMap((entry) =>
    [...collectExportedNames(options.modules, entry.file)].map((name) => ({
      importPath: join(options.packageName, entry.key),
      name,
      declared: findExport(options.modules, entry.file, name),
    })),
  );

  const publicKeys = new Set(
    exported.flatMap((name) => (name.declared === null ? [] : [renderKey(name.declared)])),
  );

  const lines = exported.flatMap((found) => {
    if (found.declared === null) {
      return [`${found.importPath} ${found.name}`];
    }

    const members = collectDeclared(found.declared, {
      file: found.declared.file,
      path: found.name,
      open: new Set(),
      modules: options.modules,
      publicKeys,
      closedTypes: options.closedTypes,
    });

    return [found.name, ...members].map((line) => `${found.importPath} ${line}`);
  });

  return [...new Set(lines)].toSorted();
}

// Each name that a file exports, those that an export * passes on among them
function collectExportedNames(modules: SourceModules, file: string): ReadonlySet<string> {
  const sourceModule = modules.get(file);

  const names = new Set(sourceModule?.exports.keys());

  for (const star of sourceModule?.stars ?? []) {
    for (const name of collectExportedNames(modules, star)) {
      names.add(name);
    }
  }

  return names;
}

// Where a name is declared, which can be another file than the one that exports it
interface Declared {
  readonly file: string;

  readonly name: string;
}

// Where a name that a file exports is declared, or null for one from outside the workspace.
function findExport(modules: SourceModules, file: string, name: string): Declared | null {
  const from = modules.get(file)?.exports.get(name);

  if (from !== undefined) {
    if (from.file === null || from.name === null) {
      return null;
    }

    return from.file === file
      ? findLocal(modules, file, from.name)
      : findExport(modules, from.file, from.name);
  }

  for (const star of modules.get(file)?.stars ?? []) {
    const found = findExport(modules, star, name);

    if (found !== null) {
      return found;
    }
  }

  return null;
}

// What a name means inside a file, or null for a type parameter, a global, or a name from outside the
// workspace.
function findLocal(modules: SourceModules, file: string, name: string): Declared | null {
  const sourceModule = modules.get(file);

  if (sourceModule?.declarations.has(name) === true) {
    return { file, name };
  }

  const imported = sourceModule?.imports.get(name);

  return imported === undefined || imported.file === null || imported.name === null
    ? null
    : findExport(modules, imported.file, imported.name);
}

function renderKey(declared: Declared): string {
  return `${declared.file} ${declared.name}`;
}

interface Place {
  // the file that holds the node
  readonly file: string;

  // the names that lead to the node, such as WriteTx.hold
  readonly path: string;

  // the declarations that the node is in, and the type parameters around it, which name none
  readonly open: ReadonlySet<string>;

  readonly modules: SourceModules;

  // the declarations that an entry exports, which have lines of their own
  readonly publicKeys: ReadonlySet<string>;

  readonly closedTypes: ReadonlySet<string>;
}

// The members of what a name declares, each under the path of the place that names it: a type that
// no entry exports has no name to list. It reads the code and works no type out, so a key that only a
// library's type holds has no line, and a Pick or an Omit lists the whole type it takes from.
function collectDeclared(declared: Declared, place: Place): string[] {
  const key = renderKey(declared);

  if (place.open.has(key) || place.closedTypes.has(key)) {
    return [];
  }

  return collectMembers(place.modules.get(declared.file)?.declarations.get(declared.name), {
    ...place,
    file: declared.file,
    open: new Set([...place.open, key]),
  });
}

const memberKinds = new Set([
  'TSPropertySignature',
  'TSMethodSignature',
  'PropertyDefinition',
  'MethodDefinition',
  'Property',
]);

// The members in a node and in everything under it.
function collectMembers(node: unknown, place: Place): string[] {
  if (Array.isArray(node)) {
    return node.flatMap((part: unknown) => collectMembers(part, place));
  }

  const kind = isRecord(node) ? node['type'] : undefined;

  if (!isRecord(node) || typeof kind !== 'string') {
    return [];
  }

  const isMember = memberKinds.has(kind) && node['kind'] !== 'constructor';
  const memberPath = isMember ? pickMemberPath(node) : null;

  // a private member, or one under a computed key such as a symbol, is no name that others write
  if (isMember && memberPath === null) {
    return [];
  }

  const path = memberPath === null ? place.path : `${place.path}${memberPath}`;

  const inside = {
    ...place,
    path,
    open: new Set([...place.open, ...listTypeParameters(node, place.file)]),
  };

  const reference = findReference(node, kind, inside);
  const isOwn = reference !== null && !place.publicKeys.has(renderKey(reference));

  return [
    ...(memberPath === null ? [] : [path]),
    ...(isOwn ? collectDeclared(reference, inside) : []),
    ...collectMembers(pickParts(node, kind), inside),
  ];
}

type SyntaxNode = Readonly<Record<string, unknown>>;

// How code reaches a member, such as .hold, or null for one that no other package can write: a private one, or one
// under a computed key, such as a symbol.
function pickMemberPath(node: SyntaxNode): string | null {
  const key = node['key'];

  if (!isRecord(key) || node['computed'] === true || node['accessibility'] === 'private') {
    return null;
  }

  if (key['type'] === 'Identifier' && typeof key['name'] === 'string') {
    // a brand, such as __action, marks a type and holds no value
    return key['name'].startsWith('__') ? null : `.${key['name']}`;
  }

  return key['type'] === 'Literal' ? `['${String(key['value'])}']` : null;
}

// The type parameters of a node, which hide a declaration of the same name in the file.
function listTypeParameters(node: SyntaxNode, file: string): string[] {
  const list = node['typeParameters'];
  const params = isRecord(list) && Array.isArray(list['params']) ? list['params'] : [];

  return params.flatMap((param: unknown) => {
    const id = isRecord(param) ? param['name'] : undefined;

    return isRecord(id) ? [renderKey({ file, name: String(id['name']) })] : [];
  });
}

// The part of each kind of node that can name another declaration
const referenceKeys: Readonly<Record<string, string>> = {
  TSTypeReference: 'typeName',
  TSTypeQuery: 'exprName',
  TSInterfaceHeritage: 'expression',
  TSClassImplements: 'expression',
  ClassDeclaration: 'superClass',
  VariableDeclarator: 'init',
  Property: 'value',
  PropertyDefinition: 'value',
  SpreadElement: 'argument',
  TSAsExpression: 'expression',
  TSSatisfiesExpression: 'expression',
};

function findReference(node: SyntaxNode, kind: string, place: Place): Declared | null {
  // an annotation says what a value shows, so the value itself adds nothing
  const isAnnotated = kind === 'VariableDeclarator' && pickAnnotation(node) !== null;
  const target = isAnnotated ? null : node[referenceKeys[kind] ?? ''];

  if (!isRecord(target) || target['type'] !== 'Identifier' || typeof target['name'] !== 'string') {
    return null;
  }

  return place.open.has(renderKey({ file: place.file, name: target['name'] }))
    ? null
    : findLocal(place.modules, place.file, target['name']);
}

// The type that a const is annotated with, or null for one with none.
function pickAnnotation(node: SyntaxNode): unknown {
  const id = node['id'];

  return isRecord(id) ? id['typeAnnotation'] : null;
}

const functionKinds = new Set([
  'FunctionDeclaration',
  'FunctionExpression',
  'ArrowFunctionExpression',
]);

// The parts of a node that another package can see: a function's signature and never its body, and
// of a value only what an object or a function shows.
function pickParts(node: SyntaxNode, kind: string): readonly unknown[] {
  if (kind === 'ObjectPattern' || kind === 'Identifier') {
    return [node['typeAnnotation']];
  }

  if (kind === 'AssignmentPattern') {
    return [node['left']];
  }

  // what a type is compared with is no part of what it gives
  if (kind === 'TSConditionalType') {
    return [node['trueType'], node['falseType']];
  }

  if (kind === 'VariableDeclarator') {
    return [pickAnnotation(node) ?? node['init']];
  }

  if (functionKinds.has(kind)) {
    return [node['typeParameters'], node['params'], node['returnType'] ?? pickReturned(node)];
  }

  if (kind === 'CallExpression') {
    return pickSchemaParts(node);
  }

  const isHidden =
    kind === 'BlockStatement' ||
    kind === 'TemplateLiteral' ||
    (kind.endsWith('Expression') &&
      kind !== 'ObjectExpression' &&
      kind !== 'ParenthesizedExpression' &&
      kind !== 'TSAsExpression' &&
      kind !== 'TSSatisfiesExpression');

  return isHidden
    ? []
    : Object.entries(node).flatMap(([key, part]) => (key === 'key' || key === 'id' ? [] : [part]));
}

// The function or the object that a function with no return type returns.
function pickReturned(node: SyntaxNode): unknown {
  const body = node['body'];

  if (!isRecord(body) || body['type'] !== 'BlockStatement') {
    return body;
  }

  const statements = Array.isArray(body['body']) ? body['body'] : [];

  return statements.flatMap((statement: unknown) =>
    isRecord(statement) && statement['type'] === 'ReturnStatement' ? [statement['argument']] : [],
  );
}

const keyedCalls = new Set(['object', 'strictObject', 'looseObject', 'extend', 'safeExtend']);

// The parts that hold the keys of a zod schema that a chain of calls on z builds, such as
// z.object({ on: z.string() }).meta({ field: 'trigger' }), or none for any other call. An object
// that another call takes, such as meta, holds options and no key of a value.
function pickSchemaParts(node: SyntaxNode): readonly unknown[] {
  const callee = node['callee'];
  const from = isRecord(callee) ? callee['object'] : undefined;
  const method = isRecord(callee) ? callee['property'] : undefined;

  if (!isRecord(from) || !isRecord(method) || !isZodChain(from)) {
    return [];
  }

  const taken: readonly unknown[] = Array.isArray(node['arguments']) ? node['arguments'] : [];

  if (keyedCalls.has(String(method['name']))) {
    return [from, ...taken.slice(0, 1)];
  }

  const parts = taken.flatMap((part) =>
    isRecord(part) && part['type'] === 'ArrayExpression' ? part['elements'] : [part],
  );

  return [from, ...parts.filter((part) => isRecord(part) && isZodChain(part))];
}

function isZodChain(node: SyntaxNode): boolean {
  if (node['type'] === 'Identifier') {
    return node['name'] === 'z';
  }

  const callee = node['type'] === 'CallExpression' ? node['callee'] : undefined;
  const from = isRecord(callee) ? callee['object'] : undefined;

  return isRecord(from) && isZodChain(from);
}
