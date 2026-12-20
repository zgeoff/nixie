import type { Sandbox, SandboxAdapter, SandboxSpec, ToolTargetResolver } from '@heynixie/sandbox';
import { GUEST_TOOL_PORT, STOP_GRACE_MS, requireSandboxSpec } from '@heynixie/sandbox';
import { BACKUP_OPT_OUT_REFUSAL } from '../constants.ts';
import { buildRouteRegistry } from '../routing/build-route-registry.ts';
import type { ImpPort } from '../types.ts';
import { buildImpSandbox } from './build-imp-sandbox.ts';

export interface ImpSandboxesPlan {
  readonly port: ImpPort;
  readonly toolTarget: ToolTargetResolver;

  // the guest port of the tool route; a test impd that runs guest commands on the host sets its own
  readonly guestToolPort?: number;
}

export interface ImpSandboxImage {
  readonly name: string;

  // a reference pinned by its digest
  readonly ref: string;
}

export interface ImpSandboxes extends SandboxAdapter {
  // makes impd hold the image under its name, at the reference's digest
  readonly addImage: (image: ImpSandboxImage) => Promise<void>;
}

const OWNER_LABEL = 'nixie-owner';

// Sandboxes as imps of impd: each a microVM with no network policy and no backup, whose tool route
// is impd's reverse forward from a port on the guest's loopback to the host's tool target.
export function startImpSandboxes(plan: ImpSandboxesPlan): ImpSandboxes {
  const guestToolPort = plan.guestToolPort ?? GUEST_TOOL_PORT;

  const routes = buildRouteRegistry({
    port: plan.port,
    toolTarget: plan.toolTarget,
    guestToolPort,
  });

  const getSandbox = (id: string, spec: SandboxSpec): Sandbox =>
    buildImpSandbox({
      port: plan.port,
      routes,
      guestToolPort,
      killGraceMs: STOP_GRACE_MS,
      id,
      spec,
    });

  const images = new Map<string, ImpSandboxImage>();

  const addImage = async (image: ImpSandboxImage): Promise<void> => {
    await addPinnedImage(plan.port, image);

    images.set(image.name, image);
  };

  return {
    addImage,
    create: async (spec) => {
      requireSandboxSpec(spec);

      await requireSafeImpd(plan.port);

      const image = images.get(spec.image);

      // impd evicts an unpinned image that no imp uses, so a create adds again an image that this
      // process added before
      if (image !== undefined) {
        await addImage(image);
      }

      const sandbox = getSandbox(buildImpName(), spec);

      try {
        await plan.port.createImp({
          name: sandbox.id,
          image: spec.image,
          vcpus: spec.limits.vcpus,
          memoryMib: spec.limits.memoryMiB,
          diskMib: spec.limits.diskMiB,
          labels: { [OWNER_LABEL]: spec.owner },
          policy: 'none',
        });

        await sandbox.toolRoute();
      } catch (error) {
        await sandbox.destroy();

        throw error;
      }

      return sandbox;
    },

    // Removes every imp with this owner label, whoever made it, so hosts that share one impd pass
    // owners of their own.
    removeOwned: async (owner) => {
      const imps = await plan.port.listImps();

      const owned = imps.filter((imp) => imp.labels[OWNER_LABEL] === owner);

      await Promise.all(owned.map((imp) => routes.close(imp.name)));
      await Promise.all(owned.map((imp) => plan.port.removeImp(imp.name)));

      return owned.length;
    },
    checkRuntime: async (signal) => {
      try {
        await plan.port.readFeatures(signal);

        return { isReady: true, reason: null };
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);

        return { isReady: false, reason: `impd is not ready: ${detail}` };
      }
    },
  };
}

async function addPinnedImage(port: ImpPort, image: ImpSandboxImage): Promise<void> {
  const digest = findPinnedDigest(image.ref);

  if (digest === undefined) {
    throw new Error(`the image ${image.name} is not pinned by digest: ${image.ref}`);
  }

  const images = await port.listImages();

  const held = images.find((row) => row.name === image.name);

  if (held === undefined) {
    await createImpImage(port, { name: image.name, digest, ref: image.ref });

    return;
  }

  if (held.digest !== digest && findPinnedDigest(held.ref) !== digest) {
    throw new Error(
      `impd holds the image ${image.name} at ${held.digest} from ${held.ref}, not ${digest}`,
    );
  }
}

function findPinnedDigest(ref: string): string | undefined {
  return /@(?<digest>sha256:[\da-f]{64})$/u.exec(ref)?.groups?.['digest'];
}

// impd's refusal names neither the image nor the reference, so the host owner could not tell which
// image to add.
async function createImpImage(port: ImpPort, image: Parameters<ImpPort['addImage']>[0]) {
  try {
    await port.addImage(image);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    throw new Error(`impd did not add the image ${image.name} from ${image.ref}: ${reason}`, {
      cause: error,
    });
  }
}

// A sandbox's guest may hold the user's conversation or files, so impd must keep it off the network
// and out of its backups; on an impd that does neither, nixie holds no sandbox.
async function requireSafeImpd(port: ImpPort): Promise<void> {
  const features = await port.readFeatures();

  if (!features.isEgressEnforced) {
    throw new Error(
      'impd does not report egress.isEnforced as true, so it cannot keep a sandbox off the network and nixie holds no sandbox. Run nixie on an impd that enforces egress.',
    );
  }

  if (!features.hasBackupOptOut) {
    throw new Error(BACKUP_OPT_OUT_REFUSAL);
  }
}

// impd takes a name of at most 31 lowercase letters, digits and hyphens that starts with a letter.
function buildImpName(): string {
  return `nixie-${crypto.randomUUID().replaceAll('-', '').slice(0, 24)}`;
}
