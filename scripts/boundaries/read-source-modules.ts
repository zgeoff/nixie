import { dirname, extname, join } from 'node:path';
import { readOxcParser } from '@zgeoff/chex/src/test-layout/read-oxc-parser.ts';
import { isRecord } from '@zgeoff/std';
import { readWorkspaceFiles } from './read-workspace-files.ts';
import type { ImportedName, SourceModule } from './types.ts';

interface PackageWalk {
  readonly workspaceFiles: ReadonlyMap<string, string>;
  readonly checked: ReadonlySet<string>;
  readonly prefix: string;
}

// Follow workspace imports and exports. When listing one package, read its own declarations even
// if an earlier package already reached them. For a dependency, checking its whole graph once suffices.
export async function readSourceModules(
  root: string,
  entryFiles: readonly string[],
  walk?: PackageWalk,
): Promise<ReadonlyMap<string, SourceModule>> {
  const parser = await readOxcParser();

  const workspaceFiles = walk === undefined ? await readWorkspaceFiles(root) : walk.workspaceFiles;

  const modules = new Map<string, SourceModule>();

  let waiting = [...new Set(entryFiles)];

  while (waiting.length > 0) {
    const found = await Promise.all(
      waiting.map((file) => readModule(root, file, parser, workspaceFiles)),
    );

    for (const sourceModule of found) {
      modules.set(sourceModule.file, sourceModule);
    }

    const names = found.flatMap((sourceModule) => [
      ...sourceModule.imports.values(),
      ...sourceModule.exports.values(),
    ]);

    const named = [
      ...found.flatMap((sourceModule) => sourceModule.stars),
      ...names.flatMap((name) => (name.file === null ? [] : [name.file])),
    ];

    waiting = [...new Set(named)].filter(
      (file) =>
        !modules.has(file) &&
        (walk === undefined || file.startsWith(walk.prefix) || !walk.checked.has(file)),
    );
  }

  return modules;
}

type OxcParser = Awaited<ReturnType<typeof readOxcParser>>;

async function readModule(
  root: string,
  file: string,
  parser: OxcParser,
  workspaceFiles: ReadonlyMap<string, string>,
): Promise<SourceModule> {
  const source = await Bun.file(join(root, file)).text();

  const parsed = parser.parseSync(file, source);

  if (parsed.errors.length > 0) {
    throw new SyntaxError(`${file} does not parse: ${parsed.errors[0]?.message ?? ''}`);
  }

  const resolveFile = (specifier: string): string | null => {
    if (!specifier.startsWith('.')) {
      return workspaceFiles.get(specifier) ?? null;
    }

    // the repo's own imports name a file with its extension, and only generated code leaves it out
    return extname(specifier) === '' ? null : join(dirname(file), specifier);
  };

  const imports = new Map<string, ImportedName>();

  for (const statement of parsed.module.staticImports) {
    const from = resolveFile(statement.moduleRequest.value);

    for (const entry of statement.entries) {
      const name = entry.importName.kind.startsWith('Default') ? 'default' : entry.importName.name;

      imports.set(entry.localName.value, { file: from, name });
    }
  }

  const exports = new Map<string, ImportedName>();

  const stars: string[] = [];

  for (const entry of parsed.module.staticExports.flatMap((statement) => statement.entries)) {
    const from = entry.moduleRequest === null ? file : resolveFile(entry.moduleRequest.value);
    const name = entry.exportName.kind.startsWith('Default') ? 'default' : entry.exportName.name;

    if (name !== null) {
      exports.set(name, {
        file: from,
        name: entry.moduleRequest === null ? entry.localName.name : entry.importName.name,
      });
    } else if (from !== null) {
      stars.push(from);
    }
  }

  return { file, imports, exports, stars, declarations: collectDeclarations(parsed.program.body) };
}

// The nodes that declare each name at the top of a file: a function has one per overload.
function collectDeclarations(body: readonly unknown[]): Map<string, unknown[]> {
  const declarations = new Map<string, unknown[]>();

  for (const statement of body) {
    const isExport = isRecord(statement) && statement['type'] === 'ExportNamedDeclaration';
    const declaration = isExport ? statement['declaration'] : statement;

    if (!isRecord(declaration)) {
      continue;
    }

    const declarators = declaration['declarations'];
    const nodes: readonly unknown[] = Array.isArray(declarators) ? declarators : [declaration];

    for (const node of nodes) {
      const id = isRecord(node) ? node['id'] : undefined;
      const name = isRecord(id) ? id['name'] : undefined;

      if (typeof name === 'string') {
        declarations.set(name, [...(declarations.get(name) ?? []), node]);
      }
    }
  }

  return declarations;
}
