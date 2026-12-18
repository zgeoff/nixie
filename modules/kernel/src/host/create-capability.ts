import { z } from 'zod';
import { buildInputDigest } from '../act/build-input-digest.ts';
import type { KernelActions } from '../act/create-actions.ts';
import { parseActInput } from '../act/parse-act-input.ts';
import { readStoppedCause } from '../act/read-stopped-cause.ts';
import type { ActionsEnv } from '../act/types.ts';
import { isRowUseAllowed } from '../authoring/is-row-use-allowed.ts';
import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { EventEnvelope, SubjectRef } from '../core-tier/types.ts';
import type { InstalledOperation, KernelContext } from '../kernel-parts.ts';
import type { ActOptions, Actor, Listing, UntypedCapability } from '../types.ts';
import { buildToolName } from './build-tool-name.ts';
import { collectToolNameIssues } from './collect-tool-name-issues.ts';

export interface CapabilityDeps {
  readonly actions: KernelActions;
  readonly context: KernelContext;
  readonly env: ActionsEnv;
  readonly causeTypes: ReadonlySet<string>;
}

export interface CapabilityGrant {
  readonly actor: Actor;
  readonly reach: readonly string[];
  readonly cause: readonly SubjectRef[];
  readonly onlyUses: readonly UseLimit[];
  readonly inspection: boolean;

  // The transport a presence must come through, such as a client's push; null accepts none.
  readonly transport: string | null;
}

// What one actor may do: the operations in its reach, for the causes it acts in. A name outside
// the reach is unreachable even when a caller gets past the type check, and narrowing never widens.
export function createCapability(deps: CapabilityDeps, grant: CapabilityGrant): UntypedCapability {
  const reach = new Set(grant.reach);

  const operations = deps.context.operations;

  const rows = new Set(operations.rows());

  const missing = grant.reach.find((name) => !rows.has(name));

  if (missing !== undefined) {
    throw new Error(`no feature in this host declares ${missing}`);
  }

  const fixed = grant.reach
    .flatMap((name) => operations.get(name) ?? [])
    .filter((entry) => entry.row === null);

  const issues = collectToolNameIssues(
    fixed.map((entry) => ({ operation: entry.name, toolName: entry.operation.toolName })),
  );

  if (issues.length > 0) {
    throw new Error(`this capability cannot be made: ${issues.join('; ')}`);
  }

  const unknownCause = grant.cause.find((subject) => !deps.causeTypes.has(subject.type));

  if (unknownCause !== undefined) {
    throw new Error(
      `the cause type ${unknownCause.type} is not declared: the kernel, a feature or a core package in the host plan's coreSubjects declares each cause type`,
    );
  }

  deps.context.grants.add(grant.cause);

  const fixedToolNames = new Set(
    fixed.map((entry) => buildToolName(entry.name, entry.operation.toolName)),
  );

  // What it may ask for now, in the order of its rows. One that came later is left out when its tool
  // name is taken, so nothing from outside stands in for an operation of nixie's.
  const listOffered = (): readonly InstalledOperation[] => {
    const taken = new Set(fixedToolNames);

    return grant.reach.flatMap((row) =>
      operations.listRow(row).flatMap((name) => {
        const entry = operations.get(name);

        if (entry === undefined || entry.row === null) {
          return entry ?? [];
        }

        const toolName = buildToolName(name, entry.operation.toolName);

        if (taken.has(toolName) || !isRowUseAllowed(grant.onlyUses, entry)) {
          return [];
        }

        taken.add(toolName);

        return entry;
      }),
    );
  };

  const findOffered = (name: string): InstalledOperation | undefined =>
    reach.has(name) && operations.get(name)?.row === null
      ? operations.get(name)
      : listOffered().find((entry) => entry.name === name);

  const actUnchecked = (name: string, input: unknown, options: ActOptions = {}) => {
    const known = operations.get(name);

    if (known === undefined || !reach.has(known.row ?? name)) {
      return Promise.resolve({ kind: 'unreachable', operation: name } as const);
    }

    const presence = options.presence ?? null;

    if (presence !== null && presence.transport !== grant.transport) {
      return Promise.resolve({
        kind: 'invalid',
        issues: [
          {
            path: ['presence'],
            message: `this capability takes no presence from ${presence.transport}`,
          },
        ],
      } as const);
    }

    return deps.actions.act({
      actor: grant.actor,
      cause: grant.cause,
      onlyUses: grant.onlyUses,
      operation: name,
      isOffered: findOffered(name) !== undefined,
      input,
      inspection: grant.inspection,
      presence,
      once: options.once ?? null,
      waitForOutcomeMs: options.waitForOutcomeMs ?? null,
      signal: options.signal ?? null,
    });
  };

  return {
    actor: grant.actor,
    cause: grant.cause,
    reach: grant.reach,
    onlyUses: grant.onlyUses,
    actUnchecked,
    digest: (name, input) => {
      const entry = findOffered(name);

      if (entry === undefined) {
        return {
          kind: 'invalid',
          issues: [{ path: [], message: `${name} is outside this capability` }],
        };
      }

      const parsed = parseActInput(entry.operation, input);

      if (parsed.kind === 'invalid') {
        return parsed;
      }

      return {
        kind: 'parsed',
        inputDigest: buildInputDigest(entry.name, parsed.plain, deps.env.fingerprint),
      };
    },
    findAction: (name, once) =>
      reach.has(operations.get(name)?.row ?? name)
        ? deps.actions.findAction({ operation: name, once })
        : Promise.resolve(null),
    stopped: deps.context.grants.signalFor(grant.cause),
    readListing: (name) => {
      const entry = operations.get(name);

      return entry === undefined || !reach.has(entry.row ?? name) ? null : buildListing(entry);
    },
    list: () => listOffered().map((entry) => buildListing(entry)),
    narrowUnchecked: (narrower, cause, onlyUses = []) => {
      const wider = narrower.filter((name) => !reach.has(name));

      if (wider.length > 0) {
        throw new Error(`a narrowed capability cannot reach ${wider.join(', ')}`);
      }

      return createCapability(deps, {
        actor: grant.actor,
        reach: narrower,
        cause: [...grant.cause, ...cause],
        onlyUses: [...grant.onlyUses, ...onlyUses],
        inspection: grant.inspection,
        transport: grant.transport,
      });
    },
    follow: (afterSeq, signal) => followLog(deps, buildFollowScope(grant, fixed), afterSeq, signal),
  };
}

function buildListing(entry: InstalledOperation): Listing {
  const operation = entry.operation;

  return {
    operation: entry.name,
    toolName: buildToolName(entry.name, operation.toolName),
    description: operation.description,
    input: z.toJSONSchema(operation.input, { io: 'input' }),
    output: z.toJSONSchema(operation.output, { io: 'output' }),
    refusal: operation.refusal === undefined ? null : z.toJSONSchema(operation.refusal),
    effects: entry.effects,
  };
}

const FOLLOW_EVERY_MS = 250;

// The changes a capability may see: the whole log for the user's own view, and otherwise only the
// events of the areas its reach names, the kernel's records only when it reaches a kernel operation.
interface FollowScope {
  readonly isWholeLog: boolean;
  readonly features: ReadonlySet<string>;
  readonly cause: readonly SubjectRef[];
}

// Ends once a subject of the capability's cause is stopped.
async function* followLog(
  deps: CapabilityDeps,
  scope: FollowScope,
  afterSeq: number,
  signal: AbortSignal,
): AsyncIterable<EventEnvelope> {
  let cursor = afterSeq;

  while (!signal.aborted) {
    const query = { afterSeq: cursor, limit: 100 };

    const page = await deps.context.read(async (ktx) => ({
      stopped: await readStoppedCause(ktx, scope.cause),
      events: await deps.context.log.read(ktx.tx, query),
    }));

    if (page.stopped !== null) {
      return;
    }

    const events = page.events;

    for (const event of events) {
      cursor = event.seq;

      if (isFollowed(scope, event.kind)) {
        yield event;
      }
    }

    if (events.length === 0) {
      await deps.context.clock.sleep(FOLLOW_EVERY_MS, signal);
    }
  }
}

function isFollowed(scope: FollowScope, kind: string): boolean {
  return scope.isWholeLog || scope.features.has(kind.slice(0, kind.indexOf('.')));
}

function buildFollowScope(
  grant: CapabilityGrant,
  installed: readonly InstalledOperation[],
): FollowScope {
  return {
    isWholeLog: grant.inspection,
    features: new Set(installed.map((entry) => entry.feature)),
    cause: grant.cause,
  };
}
