import { serviceUseMark } from '../feature-kit/service-use-mark.ts';
import type {
  Feature,
  InstalledUse,
  ReadTx,
  RunningService,
  Scope,
  Service,
  ServiceAccess,
  ServiceContext,
  ServiceUse,
  UseBinding,
  WiredRead,
  WiredTx,
  WriteTx,
} from '../types.ts';

export interface TestServiceSpec<Key extends string, Owner extends Feature> {
  readonly key: Key;
  readonly owner?: Owner;
  readonly access?: ServiceAccess;
  readonly check?: Service['check'];
  readonly checkInput?: Service['checkInput'];
  readonly listRowNames?: Service['listRowNames'];

  // What the service does as it starts; nothing by default.
  readonly start?: (uses: readonly InstalledUse[], context: ServiceContext) => RunningService;
}

interface HandedTx {
  readonly action?: { readonly widensAccess: boolean };
}

// A use whose service runs the code it is given in the using feature's transaction, as far as the
// service's access goes, as a real service runs its own code there.
export interface TestUse<S extends Scope> extends ServiceUse<string, S> {
  readonly write: <T>(wired: WiredTx, work: (tx: WriteTx<S>) => Promise<T>) => Promise<T>;
  readonly read: <T>(wired: WiredRead, work: (tx: ReadTx<S>) => Promise<T>) => Promise<T>;

  // The name of the feature the host bound the use to, or null before it bound it.
  readonly readFeature: () => string | null;

  // What the action that hands over its transaction says of access, or null outside an action.
  readonly readWidensAccess: (tx: HandedTx) => boolean | null;
}

export interface TestService<Key extends string, Owner extends Feature> {
  readonly service: Service<Key, Owner>;
  readonly buildUse: <S extends Scope>(runsOn?: ServiceUse<string, S>) => TestUse<S>;
}

// A small service for the kernel's own tests, which does only what each test gives it.
export function buildTestService<const Key extends string, Owner extends Feature = Feature>(
  spec: TestServiceSpec<Key, Owner>,
): TestService<Key, Owner> {
  return {
    service: {
      key: spec.key,
      ...(spec.owner === undefined ? {} : { owner: spec.owner }),
      ...(spec.access === undefined ? {} : { access: spec.access }),
      ...(spec.check === undefined ? {} : { check: spec.check }),
      ...(spec.checkInput === undefined ? {} : { checkInput: spec.checkInput }),
      ...(spec.listRowNames === undefined ? {} : { listRowNames: spec.listRowNames }),
      start: spec.start ?? (() => ({})),
    },
    buildUse: <S extends Scope>(runsOn?: ServiceUse<string, S>) =>
      buildTestUse<S>(spec.key, runsOn),
  };
}

function buildTestUse<S extends Scope>(
  service: string,
  runsOn: ServiceUse<string, S> | undefined,
): TestUse<S> {
  const held: { binding: UseBinding<S> | null } = { binding: null };

  const readBinding = (): UseBinding<S> => {
    if (held.binding === null) {
      throw new Error(`the ${service} use is not bound to a feature in a running host`);
    }

    return held.binding;
  };

  return {
    service,
    ...(runsOn === undefined ? {} : { runsOn }),
    [serviceUseMark]: {
      bind: (binding) => {
        held.binding = binding;

        return () => {
          held.binding = null;
        };
      },
    },
    write: (wired, work) => readBinding().runPort(wired, work),
    read: (wired, work) => work(readBinding().enterRead(wired)),
    readFeature: () => held.binding?.feature ?? null,
    readWidensAccess: (tx) => tx.action?.widensAccess ?? null,
  };
}
