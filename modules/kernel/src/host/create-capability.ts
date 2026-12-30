import { buildActionOrigin } from '../act/build-action-origin.ts';
import { buildInputDigest } from '../act/build-input-digest.ts';
import { buildStoredFields } from '../act/build-stored-fields.ts';
import type { KernelActions } from '../act/create-actions.ts';
import { parseActInput } from '../act/parse-act-input.ts';
import { readStoppedCause } from '../act/read-stopped-cause.ts';
import type { ActionsEnv } from '../act/types.ts';
import { isBroughtAllowed } from '../authoring/is-brought-allowed.ts';
import type { UseLimit } from '../authoring/is-use-allowed.ts';
import type { EventEnvelope, SubjectRef } from '../core-tier/types.ts';
import { readActorHold } from '../holds/read-actor-hold.ts';
import type { InstalledOperation, KernelContext } from '../kernel-parts.ts';
import type { ActOptions, ActionResult, Actor, Listing, UntypedCapability } from '../types.ts';
import { buildListing, isEntryResultKept } from './build-listing.ts';
import { buildToolName } from './build-tool-name.ts';
import { buildUnknownCauseIssue } from './build-unknown-cause-issue.ts';
import { collectToolNameIssues } from './collect-tool-name-issues.ts';
import { readIsOffered } from './read-is-offered.ts';

export interface CapabilityDeps {
  readonly actions: KernelActions;
  readonly context: KernelContext;
  readonly env: ActionsEnv;
  readonly causeTypes: ReadonlySet<string>;
}

export interface CapabilityGrant {
  readonly actor: Actor;
  readonly reach: readonly string[];
  readonly onlyOperations?: readonly string[];
  readonly cause: readonly SubjectRef[];
  readonly onlyUses: readonly UseLimit[];

  // The stretch of work the capability lasts for. What the user rejects in it is not asked again.
  readonly run: SubjectRef | null;
  readonly inspection: boolean;
  readonly marksSecretOutput?: boolean;

  // The transport a presence must come through, such as a client's push; null accepts none.
  readonly transport: string | null;
}

// What one actor may do: the operations in its reach, for the causes it acts in. A name outside
// the reach is unreachable even when a caller gets past the type check, and narrowing never widens.
// An entry that stands for what a feature brings reaches the operations it brings at each call.
export function createCapability(deps: CapabilityDeps, grant: CapabilityGrant): UntypedCapability {
  const isAllowed = (name: string) => grant.onlyOperations?.includes(name) ?? true;
  const operations = deps.context.operations;

  const granted = grant.reach.filter(
    (name) => isAllowed(name) || operations.findBringer(name) !== null,
  );

  const reach = new Set(granted);
  const bringers = new Set(granted.flatMap((name) => operations.findBringer(name) ?? []));

  const installed = granted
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
    throw new Error(buildUnknownCauseIssue(unknownCause.type));
  }

  const run = grant.run;

  if (
    run !== null &&
    !grant.cause.some((subject) => subject.type === run.type && subject.id === run.id)
  ) {
    throw new Error(`the run ${run.type} is not in the capability's cause`);
  }

  deps.context.grants.add(grant.cause);

  // Worked out at the first lookup, because most capabilities never look a tool up.
  let fixedByToolName: ReadonlyMap<string, InstalledOperation> | null = null;

  // What this work may ask of the features that one feature brings now.
  const listBrought = (by: string): readonly InstalledOperation[] =>
    operations
      .listBrought(by)
      .filter(
        (entry) =>
          isAllowed(entry.name) && isBroughtAllowed(grant.onlyUses, { ...entry, broughtBy: by }),
      );

  const listReached = (): readonly InstalledOperation[] =>
    granted.flatMap((name) => {
      const bringer = operations.findBringer(name);

      return bringer === null ? readInstalled(deps, name) : listBrought(bringer);
    });

  const readActionReach = (): readonly string[] =>
    grant.onlyOperations === undefined
      ? granted.filter((name) => (operations.get(name)?.broughtBy ?? null) === null)
      : listReached().map((entry) => entry.name);

  const findReached = (name: string): InstalledOperation | undefined => {
    const entry = operations.get(name);
    const by = entry?.broughtBy ?? null;

    if (by === null) {
      return reach.has(name) ? entry : undefined;
    }

    return bringers.has(by) ? listBrought(by).find((brought) => brought.name === name) : undefined;
  };

  // One that a release removed, or that a bringer has taken away since, can still be asked what an
  // earlier action under a key became.
  const hasGone = (name: string): boolean => operations.get(name) === undefined;
  const stopped = deps.context.grants.signalFor(grant.cause);

  const readFoundAction = (name: string, once: string) => {
    const isReached = findReached(name) !== undefined;
    const askerID = isReached ? null : grant.actor.id;

    return isReached || hasGone(name)
      ? deps.actions.findAction(
          {
            key: { operation: name, once },
            askerID,
            acceptsMarkedOutput: grant.marksSecretOutput === true,
          },
          AbortSignal.any([deps.context.signal, stopped]),
        )
      : Promise.resolve(null);
  };

  const actByName = async (
    name: string,
    input: unknown,
    options: ActOptions = {},
  ): Promise<ActionResult> => {
    const reached = findReached(name);

    if (reached === undefined && !hasGone(name)) {
      return { kind: 'unreachable', operation: name };
    }

    const presence = options.presence ?? null;

    if (presence !== null && presence.transport !== grant.transport) {
      return {
        kind: 'invalid',
        issues: [
          {
            path: ['presence'],
            message: `this capability takes no presence from ${presence.transport}`,
          },
        ],
      };
    }

    const acted = deps.actions.act({
      actor: grant.actor,
      cause: grant.cause,
      onlyUses: grant.onlyUses,
      reach: readActionReach(),
      run: grant.run,
      operation: name,
      input,
      inspection: grant.inspection,
      presence,
      acceptsMarkedOutput: grant.marksSecretOutput === true,

      // The log keeps no page of a live view, and a repeat of one does no harm, so it runs again.
      once: reached?.storesResult === false ? null : (options.once ?? null),
      waitForOutcomeMs: options.waitForOutcomeMs ?? null,
      signal: options.signal ?? null,
      onStarted: options.onStarted ?? null,
    });

    const fields = reached?.operation.secret?.output ?? [];

    if (grant.marksSecretOutput !== true || fields.length === 0) {
      return acted;
    }

    const result = await acted;

    return result.kind === 'done'
      ? { ...result, value: buildStoredFields(result.value, fields) }
      : result;
  };

  return {
    actor: grant.actor,
    cause: grant.cause,
    reach: granted,
    onlyUses: grant.onlyUses,
    get origin() {
      return buildActionOrigin(operations, { ...grant, reach: readActionReach() });
    },
    actByName,
    digest: (name, input) => {
      const entry = findReached(name);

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
        inputDigest: buildInputDigest(entry, parsed.plain, deps.env.fingerprint),
        input: parsed.value,
      };
    },
    listOffered: async (wired) => {
      const offered: Listing[] = [];

      for (const entry of listReached()) {
        const isOffered = await readIsOffered(deps, wired, entry);

        if (isOffered) {
          offered.push(buildListing(entry, grant.marksSecretOutput));
        }
      }

      return offered;
    },
    findListing: (name) => {
      fixedByToolName ??= collectFixedByToolName(installed);

      const found =
        findReached(name) ??
        fixedByToolName.get(name) ??
        [...bringers]
          .flatMap((by) => listBrought(by))
          .find((entry) => buildToolName(entry.name, entry.operation.toolName) === name);

      return found === undefined ? null : buildListing(found, grant.marksSecretOutput);
    },
    isResultKept: (name) => {
      const entry = findReached(name);

      return entry === undefined || isEntryResultKept(entry, grant.marksSecretOutput);
    },
    mayReachOutside: (name) => {
      const operation = findReached(name)?.operation;

      return (
        operation?.send !== undefined ||
        operation?.prepare !== undefined ||
        operation?.startsWork === true
      );
    },
    narrowByName: (narrower, cause, onlyUses = []) => {
      const wider = narrower.filter((name) => !reach.has(name));

      if (wider.length > 0) {
        throw new Error(`a narrowed capability cannot reach ${wider.join(', ')}`);
      }

      return createCapability(deps, {
        ...grant,
        reach: narrower,
        cause: [...grant.cause, ...cause],
        onlyUses: [...grant.onlyUses, ...onlyUses],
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

function collectFixedByToolName(
  installed: readonly InstalledOperation[],
): ReadonlyMap<string, InstalledOperation> {
  return new Map(
    installed.map((entry) => [buildToolName(entry.name, entry.operation.toolName), entry]),
  );
}

const FOLLOW_EVERY_MS = 250;

// The changes a capability may see: the whole log for the user's own view, and otherwise only the
// events of the areas its reach names, the kernel's records only when it reaches a kernel operation.
interface FollowScope {
  readonly isWholeLog: boolean;
  readonly features: ReadonlySet<string>;
  readonly actorID: string;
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

    // An actor the host can't resolve reads nothing until the lookup names it again.
    const page = await deps.context.read(async (ktx) => {
      const unbound = await readActorHold(ktx, deps.context, {
        actorID: scope.actorID,
        cause: scope.cause,
      });

      return {
        stopped: await readStoppedCause(ktx, scope.cause),
        events: unbound === null ? await deps.context.log.read(ktx.tx, query) : [],
      };
    });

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
    actorID: grant.actor.id,
    cause: grant.cause,
  };
}
