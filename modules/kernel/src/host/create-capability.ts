import { z } from 'zod';
import { buildInputDigest } from '../act/build-input-digest.ts';
import type { KernelActions } from '../act/create-actions.ts';
import { parseActInput } from '../act/parse-act-input.ts';
import { readStoppedCause } from '../act/read-stopped-cause.ts';
import type { ActionsEnv } from '../act/types.ts';
import { isBroughtAllowed } from '../authoring/is-brought-allowed.ts';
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

  // The stretch of work the capability lasts for. What the user rejects in it is not asked again.
  readonly run: SubjectRef | null;
  readonly inspection: boolean;

  // The transport a presence must come through, such as a client's push; null accepts none.
  readonly transport: string | null;
}

// What one actor may do: the operations in its reach, for the causes it acts in. A name outside
// the reach is unreachable even when a caller gets past the type check, and narrowing never widens.
// An entry that stands for what a feature brings reaches the operations it brings at each call.
export function createCapability(deps: CapabilityDeps, grant: CapabilityGrant): UntypedCapability {
  const reach = new Set(grant.reach);

  const operations = deps.context.operations;

  const bringers = new Set(grant.reach.flatMap((name) => operations.findBringer(name) ?? []));

  const installed = grant.reach
    .filter((name) => operations.findBringer(name) === null)
    .map((name) => readInstalled(deps, name));

  const issues = collectToolNameIssues(
    installed.map((entry) => ({ operation: entry.name, toolName: entry.operation.toolName })),
  );

  if (issues.length > 0) {
    throw new Error(`this capability cannot be made: ${issues.join('; ')}`);
  }

  const unknownCause = grant.cause.find((subject) => !deps.causeTypes.has(subject.type));

  if (unknownCause !== undefined) {
    throw new Error(
      `the cause type ${unknownCause.type} is not declared: the kernel, a feature or a service's owner declares each cause type`,
    );
  }

  const run = grant.run;

  if (
    run !== null &&
    !grant.cause.some((subject) => subject.type === run.type && subject.id === run.id)
  ) {
    throw new Error(`the run ${run.type} is not in the capability's cause`);
  }

  deps.context.grants.add(grant.cause);

  // What this work may ask of the features that one feature brings now.
  const listBrought = (by: string): readonly InstalledOperation[] =>
    operations
      .listBrought(by)
      .filter((entry) => isBroughtAllowed(grant.onlyUses, { ...entry, broughtBy: by }));

  const listOffered = (): readonly InstalledOperation[] =>
    grant.reach.flatMap((name) => {
      const bringer = operations.findBringer(name);

      return bringer === null ? readInstalled(deps, name) : listBrought(bringer);
    });

  const findOffered = (name: string): InstalledOperation | undefined => {
    const entry = operations.get(name);
    const by = entry?.broughtBy ?? null;

    if (by === null) {
      return reach.has(name) ? entry : undefined;
    }

    return bringers.has(by) ? listBrought(by).find((brought) => brought.name === name) : undefined;
  };

  // One that a bringer brought and has taken away since can still be asked what an earlier action
  // under a key became.
  const hasGone = (name: string): boolean =>
    bringers.size > 0 && operations.get(name) === undefined;

  const stopped = deps.context.grants.signalFor(grant.cause);

  const readFoundAction = (name: string, once: string) =>
    findOffered(name) !== undefined || hasGone(name)
      ? deps.actions.findAction(
          { operation: name, once },
          AbortSignal.any([deps.context.signal, stopped]),
        )
      : Promise.resolve(null);

  const actByName = (name: string, input: unknown, options: ActOptions = {}) => {
    const offered = findOffered(name);

    if (offered === undefined && !hasGone(name)) {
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
      run: grant.run,
      operation: name,
      input,
      inspection: grant.inspection,
      presence,

      // The log keeps no page of a live view, and a view changes nothing, so a repeat reads it again.
      once: offered?.storesResult === false ? null : (options.once ?? null),
      waitForOutcomeMs: options.waitForOutcomeMs ?? null,
      signal: options.signal ?? null,
    });
  };

  return {
    actor: grant.actor,
    cause: grant.cause,
    reach: grant.reach,
    onlyUses: grant.onlyUses,
    actByName,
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
    list: () => listOffered().map((entry) => buildListing(entry)),
    isResultKept: (name) => {
      const entry = findOffered(name);

      return entry === undefined || isEntryResultKept(entry);
    },
    narrowByName: (narrower, cause, onlyUses = []) => {
      const wider = narrower.filter((name) => !reach.has(name));

      if (wider.length > 0) {
        throw new Error(`a narrowed capability cannot reach ${wider.join(', ')}`);
      }

      return createCapability(deps, {
        actor: grant.actor,
        reach: narrower,
        cause: [...grant.cause, ...cause],
        onlyUses: [...grant.onlyUses, ...onlyUses],
        run: grant.run,
        inspection: grant.inspection,
        transport: grant.transport,
      });
    },
    findAction: readFoundAction,
    stopped,
    follow: (afterSeq, signal) =>
      followLog(deps, buildFollowScope(grant, installed), afterSeq, signal),
  };
}

function readInstalled(deps: CapabilityDeps, name: string): InstalledOperation {
  const entry = deps.context.operations.get(name);

  if (entry === undefined) {
    throw new Error(`no feature in this host declares ${name}`);
  }

  return entry;
}

export function buildListing(entry: InstalledOperation): Listing {
  const operation = entry.operation;

  return {
    operation: entry.name,
    toolName: buildToolName(entry.name, operation.toolName),
    description: operation.description,
    input: z.toJSONSchema(operation.input, { io: 'input' }),
    output: z.toJSONSchema(operation.output, { io: 'output' }),
    refusal: operation.refusal === undefined ? null : z.toJSONSchema(operation.refusal),
    effects: entry.effects,
    content: operation.content ?? null,
    keepsResult: isEntryResultKept(entry),
  };
}

// Whether a repeat under the same key gives a result again: what the first became, or a new read of a
// live view. A secret comes back only once.
function isEntryResultKept(entry: InstalledOperation): boolean {
  return (entry.operation.secret?.output?.length ?? 0) === 0;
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
