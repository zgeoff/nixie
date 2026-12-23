import type { Clock } from '@heynixie/clock';
import type { Sandbox } from '@heynixie/sandbox';
import { legacyComputerOwners } from './computer-owner';
import type { ComputerFolder } from './copy-computer-folder';
import { copyComputerFolder } from './copy-computer-folder';
import type { ComputerOptions } from './start-computer';
import { writeDiskUsedMarker } from './write-disk-used-marker';

interface MoveContext {
  readonly options: ComputerOptions;
  readonly clock: Clock;
  readonly state: {
    isMoved: boolean;
    readonly moves: { count: number };
    readonly stopped: AbortController;
  };
}

// Copies the profile and the files of the earlier release's browser and shell sandboxes into the
// computer's disk and destroys both, only when every copy passed its check. It runs before the
// guest starts, so Chromium has written nothing to the new disk.
export async function moveOldSandboxes(context: MoveContext, sandbox: Sandbox): Promise<boolean> {
  if (context.state.isMoved) {
    return true;
  }

  const old = await readOldSandboxes(context);

  if (old.length === 0) {
    context.state.isMoved = true;

    return true;
  }

  context.state.moves.count += 1;

  try {
    return await moveSandboxes(context, sandbox, old);
  } finally {
    context.state.moves.count -= 1;
  }
}

interface OldSandbox {
  readonly sandbox: Sandbox;
  readonly folder: ComputerFolder;
}

async function moveSandboxes(
  context: MoveContext,
  sandbox: Sandbox,
  old: readonly OldSandbox[],
): Promise<boolean> {
  const signal = context.state.stopped.signal;
  const startedAtMs = context.clock.now();
  const copied = { files: 0, bytes: 0 };

  context.options.logger('computer.move_started', { sandboxes: old.length });

  try {
    for (const entry of old) {
      await wakeOld(entry.sandbox);

      const result = await copyComputerFolder({
        from: entry.sandbox,
        fromEnv: context.options.legacyHomeEnv ?? {},
        to: sandbox,
        toEnv: context.options.homeEnv ?? {},
        folder: entry.folder,
        signal,
      });

      copied.files += result.files;
      copied.bytes += result.bytes;
    }

    await writeDiskUsedMarker(sandbox, context.options.homeEnv ?? {});

    signal.throwIfAborted();
  } catch (error) {
    context.options.logger(
      'computer.move_failed',
      { reason: error instanceof Error ? error.message : String(error) },
      'warn',
    );

    return false;
  }

  for (const entry of old) {
    // a stop during one destroy keeps the rest
    if (signal.aborted) {
      return false;
    }

    try {
      await entry.sandbox.destroy();
    } catch (error) {
      context.options.logger('computer.move_failed', { reason: String(error) }, 'warn');

      return false;
    }
  }

  context.state.isMoved = true;

  context.options.logger('computer.move_finished', {
    ...copied,
    durationMs: context.clock.now() - startedAtMs,
  });

  return true;
}

// the earlier sandboxes, each with the folder it kept: the browser's profile and the shell's files
const legacySources = [
  { owner: legacyComputerOwners.browser, folder: 'profile' },
  { owner: legacyComputerOwners.shell, folder: 'files' },
] as const satisfies readonly { readonly owner: string; readonly folder: ComputerFolder }[];

export async function readOldSandboxes(
  context: Pick<MoveContext, 'options'>,
): Promise<readonly OldSandbox[]> {
  const listed = await Promise.all(
    legacySources.map(async (source) => {
      const sandboxes = await context.options.adapter.list(source.owner);

      return sandboxes.map((sandbox) => ({ sandbox, folder: source.folder }));
    }),
  );

  return listed.flat();
}

export async function wakeOld(sandbox: Sandbox): Promise<void> {
  if (sandbox.suspension.kind === 'memory') {
    await sandbox.suspension.wake();
  }
}
