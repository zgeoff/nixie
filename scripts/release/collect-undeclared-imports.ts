import { builtinModules } from 'node:module';

// The packages that a built module imports and its package.json doesn't declare, so nobody who
// installs it would have them. It never reports a built-in module, such as node:path. Bun's list of
// built-in modules also holds bun, ws and undici, so it never reports those either.
export function collectUndeclaredImports(
  code: string,
  declared: readonly string[],
): readonly string[] {
  const imports = new Bun.Transpiler({ loader: 'js' }).scanImports(code);

  const names = imports
    .map((entry) => entry.path)
    .filter((path) => !path.startsWith('.') && !isNodeModule(path))
    .map((path) => getPackageName(path));

  return [...new Set(names)].filter((name) => !declared.includes(name));
}

function isNodeModule(path: string): boolean {
  return path.startsWith('node:') || builtinModules.includes(path);
}

// @example/shelf of @example/shelf/parts
function getPackageName(path: string): string {
  const wordCount = path.startsWith('@') ? 2 : 1;

  return path.split('/', wordCount).join('/');
}
