import { contract } from '@heynixie/contract';
import { implement } from '@orpc/server';
import { requireLockableSession } from './sessions/require-lockable-session.ts';
import { requireOpenFor } from './sessions/require-open-for.ts';
import { requireOpenSession } from './sessions/require-open-session.ts';
import { requireSignedIn } from './sessions/require-signed-in.ts';
import type { RequestContext, SessionPort } from './types.ts';

export type TransportImplementer = ReturnType<typeof createTransportImplementer>;

// Where every procedure starts. Each entry checks who asks before the input is read, and hands the
// handler what it found, so no handler runs for somebody that nobody checked. The contract's bare
// implementer stays in here, because a procedure built from it would skip the check.
export function createTransportImplementer(signedIn: SessionPort) {
  const everything = implement(contract).$context<RequestContext>();
  const { enrol: _enrol, ...session } = contract.session;
  const bare = implement({ ...contract, session }).$context<RequestContext>();

  const lockable = bare.use((options) =>
    options.next({
      context: {
        lockableSession: requireLockableSession(options.context.uncheckedSignIn, options.errors),
      },
    }),
  );

  const caller = bare.use((options) => {
    const errors = options.errors;
    const asking = requireSignedIn(options.context.uncheckedSignIn, errors);

    return options.next({
      context: {
        // Whoever asks, once it may run the operation as its lock stands. Null is for what no locked
        // browser may ask.
        openFor: (operation: string | null) =>
          requireOpenFor({ asking, operation, signedIn }, errors),
      },
    });
  });

  return {
    // The one procedure that somebody signed out may call. It judges the sign-in itself.
    enrol: everything.session.enrol,

    // What a locked browser may call. The handler of askTap refuses a locked one all but an unlock.
    current: lockable.session.current,
    signOut: lockable.session.signOut,
    unlock: lockable.session.unlock,
    askTap: lockable.session.askTap,

    // What a reader's token may call too.
    list: caller.operations.list,
    act: caller.operations.act,
    download: caller.operations.download,

    // Everything else, for a live and open session.
    forSession: bare.use((options) => {
      const errors = options.errors;
      const lockableSession = requireLockableSession(options.context.uncheckedSignIn, errors);

      return options.next({ context: { session: requireOpenSession(lockableSession, errors) } });
    }),
    router: everything.router,
  };
}
