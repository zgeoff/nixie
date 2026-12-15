import type {
  Sandbox,
  SandboxAdapter,
  SandboxImage,
  SandboxRecorder,
  SandboxRow,
  SandboxSpec,
  ToolTargetResolver,
} from '@heynixie/sandbox';
import { createSandboxID, stopGraceMs } from '@heynixie/sandbox';
import invariant from 'tiny-invariant';
import type { PublicEgressConfig } from '../config/parse-imp-config';
import { requireImpSpec } from '../config/require-imp-spec';
import { buildRouteRegistry } from '../routing/build-route-registry';
import { buildSleepRegistry } from '../routing/build-sleep-registry';
import type { ImpPort, ModelGateway } from '../types';
import { buildGrantPath } from './build-grant-path';
import { buildImpPolicy } from './build-imp-policy';
import type { SleepRegistry } from './build-imp-sandbox';
import { buildImpSandbox } from './build-imp-sandbox';
import { probeGatewayGrants } from './probe-gateway-grants';
import { probeRevokedGrants } from './probe-revoked-grants';

export interface ImpSandboxOptions {
  readonly port: ImpPort;
  readonly recorder: SandboxRecorder;
  readonly config: { readonly publicEgress: PublicEgressConfig | null };

  readonly toolTarget: ToolTargetResolver;

  readonly modelGateway?: ModelGateway;

  readonly guestToolPort?: number;
  readonly killGraceMs?: number;
}

export function buildImpSandboxAdapter(options: ImpSandboxOptions): SandboxAdapter {
  const guestToolPort = options.guestToolPort ?? 8901;

  const routes = buildRouteRegistry({
    port: options.port,
    toolTarget: options.toolTarget,
    guestToolPort,
  });

  const sleeping = buildSleepRegistry();

  const getSandbox = (id: string, spec: SandboxSpec, isRetired = false): Sandbox =>
    buildImpSandbox({
      sleeping,
      port: options.port,
      recorder: options.recorder,
      routes,
      guestToolPort,
      killGraceMs: options.killGraceMs ?? stopGraceMs,
      id,
      spec,
      isRetired,
    });

  const getRowSandbox = makeRowSandboxReader(options, sleeping, getSandbox);

  const images = new Map<string, SandboxImage>();

  const addImage = makeImageAdder(options.port, images);

  return {
    id: 'imp',
    create: (spec) =>
      createImpSandbox(options, spec, {
        addImage,
        images,
        getSandbox,
        removeSandbox: async (id) => {
          await routes.close(id);
          await options.port.removeImp(id);
        },
      }),
    read: async (id) => {
      const row = await options.recorder.readRow('imp', id);

      return row ? getRowSandbox(row) : null;
    },
    list: async (owner) => {
      const rows = await options.recorder.list('imp', owner);
      const sandboxes = await Promise.all(rows.map((row) => getRowSandbox(row)));

      return sandboxes.filter((sandbox) => sandbox !== null);
    },
    probeSecret: makeSecretProber(options.port),
    addSecret: makeSecretAdder(options.port, options.recorder),
    removeSecret: makeSecretRemover(options.port),
    addImage,
    checkRuntime: makeRuntimeChecker(options.port),
  };
}

// A host can lose an imp with no destroy from nixie, so a row alone never proves the imp exists. With
// the gateway counting, an imp whose grants lack the gateway's path filter is retired, so the
// caller replaces it. An imp that lost a grant to a rebind is retired the same way.
function makeRowSandboxReader(
  options: ImpSandboxOptions,
  sleeping: SleepRegistry,
  getSandbox: (id: string, spec: SandboxSpec, isRetired: boolean) => Sandbox,
): (row: SandboxRow) => Promise<Sandbox | null> {
  return async (row) => {
    const isBackedUp = await options.port.readImpBackup(row.sandboxID);

    if (isBackedUp === null) {
      await options.recorder.write({
        event: 'destroyed',
        sandboxID: row.sandboxID,
        reason: 'destroyed',
      });

      return null;
    }

    sleeping.setAsleep(row.sandboxID, row.state === 'sleeping');

    const isWrongGrant = await probeWrongGrant(options, row);

    return getSandbox(row.sandboxID, row.spec, isBackedUp || isWrongGrant);
  };
}

async function probeWrongGrant(options: ImpSandboxOptions, row: SandboxRow): Promise<boolean> {
  if (options.modelGateway === undefined) {
    return probeRevokedGrants(options.port, row.sandboxID, row.spec);
  }

  return !(await probeGatewayGrants(options.port, {
    sandboxID: row.sandboxID,
    spec: row.spec,
    modelURL: options.modelGateway.modelURL,
  }));
}

function makeImageAdder(
  port: ImpPort,
  added: Map<string, SandboxImage>,
): SandboxAdapter['addImage'] {
  return async (image) => {
    const digest = findPinnedDigest(image.ref);

    if (digest === undefined) {
      throw new Error(`the image ${image.name} is not pinned by digest: ${image.ref}`);
    }

    const images = await port.listImages();

    const held = images.find((row) => row.name === image.name);

    if (held === undefined) {
      await createImpImage(port, { name: image.name, digest, ref: image.ref });
    } else if (held.digest !== digest && findPinnedDigest(held.ref) !== digest) {
      throw new Error(
        `impd holds the image ${image.name} at ${held.digest} from ${held.ref}, not ${digest}`,
      );
    }

    added.set(image.name, image);
  };
}

function findPinnedDigest(ref: string): string | undefined {
  return /@(?<digest>sha256:[\da-f]{64})$/u.exec(ref)?.groups?.['digest'];
}

// impd's refusal names neither the image nor the ref, so the log could not say which image the host
// owner must add.
async function createImpImage(
  port: ImpPort,
  image: Parameters<ImpPort['addImage']>[0],
): Promise<void> {
  try {
    await port.addImage(image);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    throw new Error(`impd did not add the image ${image.name} from ${image.ref}: ${reason}`, {
      cause: error,
    });
  }
}

interface ImpSandboxes {
  readonly addImage: SandboxAdapter['addImage'];
  readonly images: ReadonlyMap<string, SandboxImage>;
  readonly getSandbox: (id: string, spec: SandboxSpec) => Sandbox;
  readonly removeSandbox: (id: string) => Promise<void>;
}

async function createImpSandbox(
  options: ImpSandboxOptions,
  spec: SandboxSpec,
  sandboxes: ImpSandboxes,
): Promise<Sandbox> {
  await requireImpSpec(
    options.port,
    options.config.publicEgress,
    spec,
    options.modelGateway ?? null,
  );

  const image = sandboxes.images.get(spec.image);

  // impd's image eviction removes an unpinned image that no imp uses, and a token scoped to some
  // imps cannot pin one, so a create adds an image that this process added before and impd lost.
  if (image !== undefined) {
    await sandboxes.addImage(image);
  }

  const sandbox = sandboxes.getSandbox(createSandboxID(), spec);

  await options.recorder.write({ event: 'created', sandboxID: sandbox.id, adapter: 'imp', spec });

  try {
    return await setupImp(options, sandbox);
  } catch (error) {
    await sandboxes.removeSandbox(sandbox.id);

    await options.recorder.write({
      event: 'destroyed',
      sandboxID: sandbox.id,
      reason: 'create_failed',
    });

    throw error;
  }
}

async function setupImp(options: ImpSandboxOptions, sandbox: Sandbox): Promise<Sandbox> {
  await options.port.createImp({
    name: sandbox.id,
    image: sandbox.spec.image,
    vcpus: sandbox.spec.limits.vcpus,
    memoryMib: sandbox.spec.limits.memoryMiB,
    diskMib: sandbox.spec.limits.diskMiB,
    policy: buildImpPolicy(sandbox.spec),
    backup: false,
  });

  for (const grant of sandbox.spec.grants) {
    const route = grant.route ?? null;

    invariant(
      options.modelGateway === undefined || route !== null,
      'the spec check refuses a grant with no route when the gateway counts',
    );

    const hostFilter = grant.paths === undefined ? undefined : { paths: grant.paths };

    const filter =
      options.modelGateway === undefined || route === null
        ? hostFilter
        : { paths: [buildGrantPath(sandbox.id, route)] };

    await options.port.addGrant(sandbox.id, grant.secret, filter);

    await options.recorder.write({
      event: 'granted',
      sandboxID: sandbox.id,
      secret: grant.secret,
      host: grant.host,
      ...(grant.reference === undefined ? {} : { reference: grant.reference }),
      ...(grant.fingerprint === undefined ? {} : { fingerprint: grant.fingerprint }),
    });
  }

  await sandbox.toolRoute();

  return sandbox;
}

// impd refuses a grant of a secret that nixie's token may not grant (not_grantable), so a secret
// staged before the token lists it counts as missing, and a profile keeps the name it can grant.
function makeSecretProber(port: ImpPort): SandboxAdapter['probeSecret'] {
  return async (name) => {
    if ((await port.readSecretHosts(name)) === null) {
      return false;
    }

    const grantable = await port.readGrantable();

    return grantable.isAll || grantable.names.includes(name);
  };
}

function makeSecretAdder(port: ImpPort, recorder: SandboxRecorder): SandboxAdapter['addSecret'] {
  return async (secret) => {
    if ((await port.readSecretHosts(secret.name)) !== null) {
      return;
    }

    if (secret.value === null) {
      throw new Error(
        `impd holds no secret ${secret.name}, and nixie holds no credential to add it under that name`,
      );
    }

    await recorder.write({
      event: 'grant_started',
      secret: secret.name,
      host: secret.host,
      ...(secret.reference === undefined ? {} : { reference: secret.reference }),
      ...(secret.fingerprint === undefined ? {} : { fingerprint: secret.fingerprint }),
    });

    await port.addSecret({
      name: secret.name,
      value: secret.value,
      host: secret.host,
      ...(secret.header === 'bearer'
        ? { header: 'authorization', scheme: 'bearer' }
        : { header: 'x-api-key', scheme: 'raw' }),
    });
  };
}

function makeSecretRemover(port: ImpPort): SandboxAdapter['removeSecret'] {
  return async (name) => {
    if ((await port.readSecretHosts(name)) !== null) {
      await port.removeSecret(name);
    }
  };
}

function makeRuntimeChecker(port: ImpPort): SandboxAdapter['checkRuntime'] {
  return async (signal) => {
    try {
      await port.readFeatures(signal);

      return { isReady: true, reason: null };
    } catch {
      return { isReady: false, reason: 'impd does not answer' };
    }
  };
}
