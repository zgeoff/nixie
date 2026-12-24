import { cp, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

// Linux x64 alone, as the image is.
const BINDING = '@oxc-parser/binding-linux-x64-gnu';

// Puts the native half of the parser that reads scripts beside the bundle in outdir, because a bundle
// can't hold a native addon. The bundle holds the rest of the parser, and finds this by its name.
export async function writeParserBinding(outdir: string): Promise<void> {
  const processDir = dirname(Bun.fileURLToPath(import.meta.resolve('@heynixie/script-process')));
  const replayDir = dirname(Bun.resolveSync('@heynixie/script-replay', processDir));
  const parserDir = dirname(Bun.resolveSync('oxc-parser', replayDir));
  const bindingDir = dirname(Bun.resolveSync(`${BINDING}/package.json`, parserDir));
  const target = join(outdir, 'node_modules', BINDING);

  await mkdir(dirname(target), { recursive: true });
  await cp(bindingDir, target, { recursive: true, dereference: true });
}
