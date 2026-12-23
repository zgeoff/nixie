import { findKeptSandbox } from '@heynixie/sandbox';
import { computerOwner } from './computer-owner';
import { readOldSandboxes } from './move-old-sandboxes';
import { buildComputerSpec } from './ready-sandbox';
import type { ComputerContext } from './types';

// True when a computer sandbox exists that the next use would replace. It only lists, so it creates
// no sandbox and wakes none.
export async function probeSandboxReplaced(context: ComputerContext): Promise<boolean> {
  const held = context.state.sandbox;

  if (held !== null && !held.isRetired) {
    return false;
  }

  const existing = await context.options.adapter.list(computerOwner);

  if (existing.length === 0) {
    return false;
  }

  return existing.length > 1 || findKeptSandbox(existing, buildComputerSpec(context)) === undefined;
}

// True when the next use would move a disk: to a new sandbox, or from the sandboxes of an earlier
// release.
export async function probeMoveNeeded(context: ComputerContext): Promise<boolean> {
  const isReplaced = await probeSandboxReplaced(context);

  if (isReplaced) {
    return true;
  }

  if (context.state.isMoved) {
    return false;
  }

  const old = await readOldSandboxes(context);

  return old.length > 0;
}
