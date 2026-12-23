import type { Sandbox } from '@heynixie/sandbox';
import { findKeptSandbox } from '@heynixie/sandbox';
import { computerOwner } from './computer-owner';
import { readOldSandboxes } from './move-old-sandboxes';
import { buildComputerSpec, probeCopyDone } from './ready-sandbox';
import type { ComputerContext } from './types';

// True when a computer sandbox exists that the next use would replace, by what a list alone shows.
// It creates no sandbox and wakes none.
export async function probeSandboxReplaced(context: ComputerContext): Promise<boolean> {
  const existing = await readUnheldSandboxes(context);

  return isReplaced(context, existing);
}

// True when the next use would move a disk: to a new sandbox, or from the sandboxes of an earlier
// release. It wakes a lone sandbox of today's spec, whose copy state also decides whether it is
// replaced, so only a caller about to use the disk asks.
export async function probeMoveNeeded(context: ComputerContext): Promise<boolean> {
  const existing = await readUnheldSandboxes(context);

  if (isReplaced(context, existing)) {
    return true;
  }

  const [lone] = existing;

  if (lone !== undefined) {
    const isDone = await probeCopyDone(context, lone);

    if (!isDone) {
      return true;
    }
  }

  if (context.state.isMoved) {
    return false;
  }

  const old = await readOldSandboxes(context);

  return old.length > 0;
}

// the computer's sandboxes, or none while a live one is held, which needs no other
async function readUnheldSandboxes(context: ComputerContext): Promise<readonly Sandbox[]> {
  const held = context.state.sandbox;

  if (held !== null && !held.isRetired) {
    return [];
  }

  const existing = await context.options.adapter.list(computerOwner);

  return existing;
}

function isReplaced(context: ComputerContext, existing: readonly Sandbox[]): boolean {
  if (existing.length === 0) {
    return false;
  }

  return existing.length > 1 || findKeptSandbox(existing, buildComputerSpec(context)) === undefined;
}
