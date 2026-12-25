import { serviceUseMark } from '@heynixie/kernel';
import { attachKey } from './attach-key.ts';
import type { KindHost, SandboxUse } from './attach-key.ts';
import { SANDBOXES_SERVICE } from './constants.ts';
import { makePersistentSandboxes } from './life/make-persistent-sandboxes.ts';
import type { PersistentLife } from './life/make-persistent-sandboxes.ts';
import { requireAttached } from './require-attached.ts';
import { toRuntimeSpec } from './to-runtime-spec.ts';
import type {
  MovingAnswers,
  PersistentKind,
  PersistentOpenOptions,
  PersistentSandboxes,
} from './types.ts';

const MOVING_ANSWERS: MovingAnswers = {
  get wait(): never {
    throw new Error('an open that waits for the files to move is never refused');
  },
  refuse: null,
};

// A kind of sandbox that stays, one for each key, such as a desktop or a thread's model guest.
// List the result in the feature's uses.
export function createPersistentUse(kind: PersistentKind): PersistentSandboxes & SandboxUse {
  const held: { host: KindHost | null; life: PersistentLife | null } = { host: null, life: null };

  return {
    service: SANDBOXES_SERVICE,
    open: async <When extends keyof MovingAnswers = 'wait'>(
      key: string,
      options?: PersistentOpenOptions<When>,
    ) => {
      const life = requireAttached(held.life);

      const opening = await requireAttached(held.host).resolveOpening(options ?? {});

      const whenMoving = options?.whenMoving ?? 'wait';

      const opened = await life.open(key, { signal: opening.signal, whenMoving });

      return opened ?? MOVING_ANSWERS[whenMoving];
    },
    remove: (wired, key) => {
      const host = requireAttached(held.host);

      // At once, because the clean-up waits through a pause.
      return host.removeKey(wired, host.name, key, () => {
        held.life?.giveUpMove(key);
      });
    },
    [serviceUseMark]: { bind: () => () => {} },
    [attachKey]: {
      kind,
      attach: (host) => {
        held.host = host;
        held.life = makePersistentSandboxes(host.life, kind, host.name, toRuntimeSpec(kind));

        return held.life;
      },
      release: () => {
        held.host = null;
        held.life = null;
      },
    },
  };
}
