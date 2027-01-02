import type { ActionID, NextWake, Reach, ReadTx, WorkerContext } from '@heynixie/kernel';
import { toTagged } from '@zgeoff/std';
import type { ModelsDeps, ModelsScope } from '../types.ts';
import { pickOverReason } from './pick-over-reason.ts';
import { readSignIn } from './read-sign-in.ts';
import { runLook } from './run-look.ts';
import type { CodeProvider } from './run-look.ts';
import { writeFailed } from './write-failed.ts';

export interface SignInRunner {
  // Whether any provider signs in with a code.
  readonly hasCodes: boolean;
  readonly reaches: (tx: ReadTx<ModelsScope>) => Promise<readonly Reach[]>;
  readonly runSignIns: (context: WorkerContext<ModelsScope>) => Promise<NextWake>;

  // Why nixie can't reach the provider for this sign-in now, or null while it can.
  readonly findBlock: (subjectID: string) => string | null;
}

interface LastLook {
  readonly subjectID: string;
  readonly nextAtMs: number;

  // Why the rules kept nixie from the provider, or null when they didn't.
  readonly block: string | null;
}

const RESTORED = 'nixie was restored from a copy, so this sign-in ended. Connect again.';

// Gets each code that the user asked for, then asks its provider whether they typed it, as often as
// the provider wants to be asked.
export function createSignInRunner<Profile>(deps: ModelsDeps<Profile>): SignInRunner {
  const codes = collectCodeProviders(deps);

  // The last look for each provider, so an old sign-in leaves nothing behind. A restart looks at once.
  const lastLooks = new Map<string, LastLook>();

  const runSignIn = async (
    context: WorkerContext<ModelsScope>,
    code: CodeProvider,
  ): Promise<number | null> => {
    const read = await context.read(async (tx) => ({
      signIn: await readSignIn(tx, code.connectionID),
      holds: await tx.readHolds(),
    }));

    const signIn = read.signIn;

    if (signIn === null || signIn.state === 'failed') {
      return null;
    }

    const isRestored = read.holds.some((hold) => hold.reason.kind === 'restored');

    if (isRestored || signIn.endsAtMs <= context.atMs) {
      const reason = isRestored ? RESTORED : pickOverReason(signIn.state);

      await context.write((tx) =>
        writeFailed(tx, { connectionID: code.connectionID, subjectID: signIn.subjectID, reason }),
      );

      lastLooks.delete(code.connectionID);

      return null;
    }

    const last = lastLooks.get(code.connectionID);
    const heldUntilMs = last?.subjectID === signIn.subjectID ? last.nextAtMs : 0;

    if (heldUntilMs > context.atMs) {
      return Math.min(heldUntilMs, signIn.endsAtMs);
    }

    const network = context.networkFor(buildSignInReach(code, signIn.actionID));

    // A newer attempt has its own approval and wakes a fresh round.
    if (network === null) {
      return null;
    }

    const look = await runLook({ ...context, network }, code, signIn);

    if (look.nextInMs === null) {
      lastLooks.delete(code.connectionID);

      return null;
    }

    const nextAtMs = context.atMs + look.nextInMs;

    lastLooks.set(code.connectionID, { subjectID: signIn.subjectID, nextAtMs, block: look.block });

    // A code that has just come lasts longer than the wait for it did.
    return signIn.state === 'asked' ? nextAtMs : Math.min(nextAtMs, signIn.endsAtMs);
  };

  const readPending = async (tx: ReadTx<ModelsScope>) => {
    const rows = await tx.db
      .selectFrom('models_attempts as a')
      .innerJoin('models_connections as c', 'a.connection_id', 'c.connection_id')
      .select(['c.provider', 'a.action_id', 'c.connection_id'])
      .where('a.state', '<>', 'failed')
      .where('c.retired', '=', 0)
      .whereRef('c.revision', '=', 'a.revision')
      .execute();

    return rows.flatMap((row) => {
      const code = codes.find((candidate) => candidate.id === row.provider);

      return code === undefined
        ? []
        : [
            {
              ...code,
              connectionID: row.connection_id,
              actionID: toTagged<ActionID>(row.action_id),
            },
          ];
    });
  };

  return {
    hasCodes: codes.length > 0,
    reaches: async (tx) => {
      const pending = await readPending(tx);

      return pending.map((code) => buildSignInReach(code, code.actionID));
    },
    runSignIns: async (context) => {
      const pending = await context.read(readPending);
      const times = await Promise.all(pending.map((code) => runSignIn(context, code)));

      const due = times.filter((time) => time !== null);

      return { nextAtMs: due.length === 0 ? null : Math.min(...due) };
    },
    findBlock: (subjectID) => {
      const last = [...lastLooks.values()].find((look) => look.subjectID === subjectID);

      return last?.block ?? null;
    },
  };
}

function collectCodeProviders<Profile>(
  deps: ModelsDeps<Profile>,
): readonly Omit<CodeProvider, 'connectionID'>[] {
  return deps.providers.flatMap((provider) => {
    const credential = deps.credentials[provider.id];

    return provider.connect.kind === 'code' && credential !== undefined
      ? [{ id: provider.id, signIn: provider.connect, credential }]
      : [];
  });
}

function buildSignInReach(code: CodeProvider, actionID: ActionID): Reach {
  return {
    origin: code.signIn.signInOrigin,
    coveredBy: actionID,
    scope: {
      uses: [{ type: 'models.connection', id: code.connectionID }],
      input: { connectionID: code.connectionID, provider: code.id },
    },
  };
}
