import type { Sandbox, SandboxSpec } from '@heynixie/sandbox';
import { buildSandboxSpec, findKeptSandbox, sandboxSizes } from '@heynixie/sandbox';
import { computerOwner } from './computer-owner';
import { computerFolders, copyComputerFolder } from './copy-computer-folder';
import { wakeOld } from './move-old-sandboxes';
import { probeCopyIncomplete } from './probe-copy-incomplete';
import type { ComputerContext, DesktopState } from './types';
import { writeCopyState } from './write-copy-state';
import { writeDiskUsedMarker } from './write-disk-used-marker';

// The computer's sandbox: a lone one of today's spec whose copy finished, or a new one that replaces
// every other once each copy passed its check. It is null after a failed copy, with the old ones kept.
export async function readySandbox(context: ComputerContext): Promise<Sandbox | null> {
  const state = context.state;

  if (state.sandbox !== null && !state.sandbox.isRetired) {
    if (state.isAsleep) {
      await wakeSandbox(state, state.sandbox);
    }

    return state.sandbox;
  }

  const spec = buildComputerSpec(context);

  const existing = await context.options.adapter.list(computerOwner);

  const found = findKeptSandbox(existing, spec);
  const lone = existing.length === 1 ? found : undefined;

  if (lone !== undefined) {
    const isDone = await probeCopyDone(context, lone);

    if (isDone) {
      state.sandbox = lone;
      state.isAsleep = false;

      return lone;
    }
  }

  const created =
    existing.length === 0
      ? await context.options.adapter.create(spec)
      : await moveToNewSandbox(context, existing, spec);

  if (created === null) {
    return null;
  }

  state.sandbox = created;
  state.isAsleep = false;

  state.tabs.clear();

  return created;
}

async function wakeSandbox(state: DesktopState, sandbox: Sandbox): Promise<void> {
  if (sandbox.suspension.kind === 'memory') {
    await sandbox.suspension.wake();
  }

  state.isAsleep = false;
}

export async function probeCopyDone(context: ComputerContext, sandbox: Sandbox): Promise<boolean> {
  await wakeOld(sandbox);

  return !(await probeCopyIncomplete(sandbox, context.options.homeEnv ?? {}));
}

export function buildComputerSpec(context: ComputerContext): SandboxSpec {
  return buildSandboxSpec({
    kind: 'computer',
    image: context.options.image,
    owner: computerOwner,
    limits: sandboxSizes.computer,
  });
}

// The new sandbox with what the old ones held, or null when the move did not finish. The move
// counts as running from before its sandbox exists, so a waiting caller can tell why it waits.
async function moveToNewSandbox(
  context: ComputerContext,
  old: readonly Sandbox[],
  spec: SandboxSpec,
): Promise<Sandbox | null> {
  const state = context.state;
  const marked = Promise.withResolvers<void>();
  const copyState = { isWritten: false };

  state.moves.count += 1;
  state.marking = marked.promise;

  try {
    state.stopped.signal.throwIfAborted();

    // logged with its clock started before the new disk, so a preparation that stalls shows
    const startedAtMs = context.clock.now();

    context.options.logger('computer.move_started', { sandboxes: old.length });

    const created = await context.options.adapter.create(spec);

    const replacement = { old, created, startedAtMs };

    const isReplaced = await replaceOld(context, replacement, () => {
      copyState.isWritten = true;

      marked.resolve();
    });

    if (isReplaced) {
      return created;
    }

    // a stop leaves the half-copied disk, whose copy state keeps it from being a source; a disk with
    // no copy state would pass for a complete one, so it goes
    if (!state.stopped.signal.aborted || !copyState.isWritten) {
      await removeCreated(context, created);
    }

    return null;
  } finally {
    state.moves.count -= 1;

    marked.resolve();
  }
}

interface Replacement {
  readonly old: readonly Sandbox[];
  readonly created: Sandbox;
  readonly startedAtMs: number;
}

// The new disk counts as started from its first step, so a failure that leaves it behind never
// makes it a source.
async function replaceOld(
  context: ComputerContext,
  replacement: Replacement,
  onMarked: () => void,
): Promise<boolean> {
  const signal = context.state.stopped.signal;
  const homeEnv = context.options.homeEnv ?? {};
  const sources: Sandbox[] = [];
  const unverified: Sandbox[] = [];

  try {
    await writeCopyState(replacement.created, homeEnv, 'started');

    onMarked();

    for (const sandbox of replacement.old) {
      await wakeOld(sandbox);

      const isIncomplete = await probeCopyIncomplete(sandbox, homeEnv);

      (isIncomplete ? unverified : sources).push(sandbox);
    }

    const copied = { files: 0, bytes: 0 };

    for (const sandbox of sources) {
      for (const folder of computerFolders) {
        const result = await copyComputerFolder({
          from: sandbox,
          fromEnv: homeEnv,
          to: replacement.created,
          toEnv: homeEnv,
          folder,
          signal,
        });

        copied.files += result.files;
        copied.bytes += result.bytes;
      }
    }

    if (sources.length > 0) {
      await writeDiskUsedMarker(replacement.created, homeEnv);
    }

    signal.throwIfAborted();

    await writeCopyState(replacement.created, homeEnv, 'finished');

    context.options.logger('computer.move_finished', {
      ...copied,
      durationMs: context.clock.now() - replacement.startedAtMs,
    });
  } catch (error) {
    context.options.logger('computer.copy_failed', { reason: String(error) }, 'warn');

    return false;
  }

  for (const sandbox of [...sources, ...unverified]) {
    // a stop that came during the last step keeps the old disks, which the next move reads again
    if (signal.aborted) {
      return false;
    }

    await sandbox.destroy();
  }

  return true;
}

// The half-copied sandbox goes, so the next call does not take its partial disk for a kept one.
async function removeCreated(context: ComputerContext, created: Sandbox): Promise<void> {
  try {
    await created.destroy();
  } catch (error) {
    context.options.logger('computer.copy_failed', { reason: String(error) }, 'warn');
  }
}
