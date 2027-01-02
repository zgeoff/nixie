import type { SealedSecret } from '@heynixie/kernel';
import { SecretRefusedError } from '../secret-refused-error.ts';
import type { SecretSource, Sites } from '../types.ts';
import type { HeldUse } from '../use/types.ts';
import type { ServiceParts } from './service-parts.ts';
import type { SealedFor } from './to-secret-use.ts';

type UploadParts = Pick<ServiceParts, 'stored' | 'readUse' | 'holders' | 'holderOf' | 'getRunning'>;

interface Approval {
  readonly sites: Sites;
  readonly version: number;
}

// The adapter names the temporary file from the upload receipt. A later removal can use only
// that request's sites and version, even when the permission has ended in the meantime.
export function prepareUpload(
  parts: UploadParts,
  seal: (held: HeldUse) => SealedSecret,
  target: SealedFor & Required<Pick<SealedFor, 'scope'>>,
) {
  const ref = target.ref;
  const stored = parts.stored;
  const context = parts.getRunning().context;
  let uploaded: Approval | null = null;
  let reserved = false;

  const readOriginal = (sites: Sites, removing: boolean): SecretSource => ({
    read: () =>
      context.read(async (tx) => {
        const version = await stored.readKeptVersion(tx, ref);

        if (
          version === null ||
          parts.holders.get(parts.holderOf(ref)) !== target.options ||
          (uploaded !== null && uploaded.version !== version)
        ) {
          throw new SecretRefusedError('The key used for the upload is no longer available.');
        }

        const value = await stored.readValue(tx, ref);

        if (!removing && value.kind === 'present') {
          uploaded = { version, sites };
        }

        return value;
      }),
  });

  const secret = seal({
    ref,
    grantID: target.scope.grantID,
    isUpload: true,
    readUse: async () => {
      const active = await parts.readUse(target);

      if (active.grant !== undefined) {
        throw new SecretRefusedError('This upload needs a key.');
      }

      return { ...active, source: readOriginal(active.sites, false) };
    },
  });

  return {
    secret,
    sealRemoval: (url: string) => {
      const approval = uploaded;

      if (approval === null || reserved) {
        throw new SecretRefusedError('This upload has no outstanding file.');
      }

      reserved = true;

      let used = false;

      return seal({
        ref,
        removalURL: url,
        readUse: () => {
          if (used) {
            throw new SecretRefusedError('The temporary file was already claimed for removal.');
          }

          used = true;

          return Promise.resolve({
            ref,
            sites: approval.sites,
            source: readOriginal(approval.sites, true),
          });
        },
      });
    },
  };
}
