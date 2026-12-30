import { match } from 'ts-pattern';
import type { PermittedTool } from '../types.ts';
import { isMemoryTool } from './is-memory-tool.ts';

// Who asks for tools or memory for an agent. agent: an agent asking, which gives no more than it
// holds. ownOperations is null for one whose limit the registry doesn't keep.
export type Requester =
  | { readonly kind: 'owner' }
  | {
      readonly kind: 'agent';
      readonly mayUse: (operation: string) => boolean;
      readonly ownOperations: readonly string[] | null;
      readonly hasSharedMemory: boolean;
    }
  | { readonly kind: 'unknown' };

interface GrantRequest {
  // Tool names, or undefined for every tool.
  readonly tools?: readonly string[] | undefined;

  // Left undefined, shared memory is on.
  readonly memory?: boolean | undefined;
  readonly permitted: readonly PermittedTool[];

  // What reaches the shared memory, so a tool that runs one needs it.
  readonly memoryOperations: readonly string[];
  readonly requester: Requester;
}

export type PickedGrant =
  | { readonly kind: 'granted'; readonly operations: readonly string[] }
  | { readonly kind: 'unknown-requester' }
  | {
      readonly kind: 'unknown-tools';
      readonly tools: readonly string[];
      readonly available: readonly string[];
    }
  | { readonly kind: 'beyond-your-access'; readonly tools: readonly string[] }
  | { readonly kind: 'no-shared-memory' }
  | { readonly kind: 'needs-shared-memory'; readonly tools: readonly string[] };

// The operations behind the tools asked for, each permitted and within what the requester holds. What
// the request leaves undefined is the usual access, which the policy decides on, so it names no operation
// and no limit of the requester refuses it.
export function pickGrant(request: GrantRequest): PickedGrant {
  const requester = request.requester;

  if (requester.kind === 'unknown') {
    return { kind: 'unknown-requester' };
  }

  const byName = new Map(request.permitted.map((tool) => [tool.toolName, tool]));

  const names = [...new Set(request.tools)];
  const unknown = names.filter((name) => !byName.has(name));
  const needsMemory = (tool: PermittedTool) => isMemoryTool(tool, request.memoryOperations);

  // What the requester could give, so a refusal never offers a tool that the next call would refuse.
  const isGivable = (tool: PermittedTool) =>
    match(requester)
      .with({ kind: 'owner' }, () => true)
      .with(
        { kind: 'agent' },
        (agent) =>
          agent.mayUse(tool.operation) &&
          (agent.ownOperations === null || agent.ownOperations.includes(tool.operation)) &&
          (agent.hasSharedMemory || !needsMemory(tool)),
      )
      .exhaustive();

  if (unknown.length > 0) {
    const available = request.permitted.filter(isGivable).map((tool) => tool.toolName);

    return { kind: 'unknown-tools', tools: unknown, available: available.toSorted() };
  }

  const asked = names.flatMap((name) => byName.get(name) ?? []);
  const beyond = asked.filter((tool) => !isGivable(tool));

  if (beyond.length > 0) {
    return { kind: 'beyond-your-access', tools: beyond.map((tool) => tool.toolName) };
  }

  if (request.memory === true && requester.kind === 'agent' && !requester.hasSharedMemory) {
    return { kind: 'no-shared-memory' };
  }

  const needing = request.memory === false ? asked.filter((tool) => needsMemory(tool)) : [];

  if (needing.length > 0) {
    return { kind: 'needs-shared-memory', tools: needing.map((tool) => tool.toolName) };
  }

  return { kind: 'granted', operations: asked.map((tool) => tool.operation).toSorted() };
}
