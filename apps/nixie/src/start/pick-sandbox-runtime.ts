import invariant from 'tiny-invariant';
import type { NixieRuntime } from '../types.ts';
import type { NixieParts } from './types.ts';

// The one service runs the sandboxes of the model, of its code, of the computer, of its scripts, of
// the previews and of the pages it reads, so all name one runtime.
export function pickSandboxRuntime(
  parts: Pick<NixieParts, 'model' | 'code' | 'computer' | 'render' | 'scripts' | 'pages'>,
): NixieRuntime | null {
  const users = [
    parts.model?.sandboxes,
    parts.code,
    parts.computer,
    parts.render,
    parts.scripts,
    parts.pages,
  ];

  const named = users.flatMap((user) => (user === undefined ? [] : [user.runtime]));

  const runtimes = new Set(named);

  invariant(
    runtimes.size <= 1,
    'the model, its code, the computer, its scripts, the previews and its pages run on one sandbox runtime',
  );

  return named[0] ?? null;
}
