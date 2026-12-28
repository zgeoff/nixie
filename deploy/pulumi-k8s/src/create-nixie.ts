import { apps, batch, core } from '@pulumi/kubernetes';
import type { ComponentResourceOptions, CustomResourceOptions, Input } from '@pulumi/pulumi';
import { ComponentResource, all, secret } from '@pulumi/pulumi';
import { CONFIG_FILE, NIXIE_LABELS, NIXIE_PORT, ROOT_KEY_FILE } from './constants.ts';
import { mergeDependsOn } from './merge-depends-on.ts';
import { buildBackupSpec } from './pods/build-backup-spec.ts';
import { buildInstallSpec } from './pods/build-install-spec.ts';
import { buildNixieSpec } from './pods/build-nixie-spec.ts';
import { pickBackupImage } from './release/pick-backup-image.ts';
import { RELEASE_BACKUP_IMAGE } from './release/release-backup-image.ts';
import { assertSecretFileKeys } from './settings/assert-secret-file-keys.ts';
import { buildConfigText } from './settings/build-config-text.ts';
import { buildSecretFileName } from './settings/build-secret-file-name.ts';
import type { NixieArgs, NixieBackupArgs } from './types.ts';

export interface Nixie {
  readonly component: ComponentResource;

  // your ingress points here, at port 8080
  readonly service: core.v1.Service;
  readonly statefulSet: apps.v1.StatefulSet;
}

// Pulumi waits until nixie is ready, and the first start waits for the sandbox host to pull its images
const ROLLOUT_TIMEOUTS = { create: '30m', update: '30m' };

export function createNixie(
  name: string,
  args: NixieArgs,
  opts: ComponentResourceOptions = {},
): Nixie {
  assertSecretFileKeys(Object.keys(args.secretFiles ?? {}));

  if (args.settings?.['origin'] !== undefined) {
    throw new Error("settings can't take origin: give origin only as a component argument");
  }

  const component = new ComponentResource(
    'heynixie:k8s:Nixie',
    name,
    {},
    { ...opts, dependsOn: mergeDependsOn(opts.dependsOn ?? [], args.dependsOn) },
  );

  const childOptions: CustomResourceOptions = {
    parent: component,
    dependsOn: mergeDependsOn([], args.dependsOn),
  };

  const secrets = createSecrets(args, childOptions);
  const data = createData(args, secrets, childOptions);

  const service = new core.v1.Service(
    'nixie',
    {
      metadata: {
        name: 'nixie',
        namespace: args.namespace,

        // the StatefulSet names this Service, so a wait for ready pods here would never end
        annotations: { 'pulumi.com/skipAwait': 'true' },
      },
      spec: {
        selector: NIXIE_LABELS,
        ports: [{ name: 'http', port: NIXIE_PORT, targetPort: 'http' }],
      },
    },
    childOptions,
  );

  const ownDependencies = data.install === null ? [] : [data.install];

  const statefulSet = new apps.v1.StatefulSet(
    'nixie',
    {
      metadata: { name: 'nixie', namespace: args.namespace },
      spec: buildNixieSpec({
        image: args.image,
        serviceName: service.metadata.name,
        configMap: createConfig(args, childOptions),
        secret: secrets.metadata.name,
        claim: data.claim,
        hasBackup: args.backup !== undefined,
      }),
    },
    {
      ...childOptions,
      dependsOn: mergeDependsOn(ownDependencies, args.dependsOn),
      customTimeouts: ROLLOUT_TIMEOUTS,
    },
  );

  if (args.backup !== undefined) {
    createBackup(args, args.backup, { claim: data.claim, statefulSet, childOptions });
  }

  return { component, service, statefulSet };
}

// The Secret and the ConfigMap take no fixed name: Pulumi replaces each on a change, so the pod's own
// spec changes, and nixie restarts with the new values.
function createSecrets(args: NixieArgs, opts: CustomResourceOptions): core.v1.Secret {
  const files = Object.entries(args.secretFiles ?? {}).map(
    ([key, text]) => [buildSecretFileName(key), secret(text)] as const,
  );

  return new core.v1.Secret(
    'nixie-secrets',
    {
      metadata: { namespace: args.namespace },
      data: { [ROOT_KEY_FILE]: secret(args.rootKey) },

      // The cluster never gives an empty stringData back, so Pulumi would replace the Secret each time.
      ...(files.length === 0 ? {} : { stringData: Object.fromEntries(files) }),
    },
    opts,
  );
}

interface NixieData {
  readonly claim: Input<string>;

  // null on a claim that already holds a store
  readonly install: batch.v1.Job | null;
}

function createData(
  args: NixieArgs,
  secrets: core.v1.Secret,
  opts: CustomResourceOptions,
): NixieData {
  if (args.claimName !== undefined) {
    return { claim: args.claimName, install: null };
  }

  const claim = new core.v1.PersistentVolumeClaim(
    'nixie-data',
    {
      metadata: {
        name: 'nixie-data',
        namespace: args.namespace,

        // a class that waits for a pod binds the claim only once the install starts
        annotations: { 'pulumi.com/skipAwait': 'true' },
      },
      spec: {
        accessModes: ['ReadWriteOnce'],
        storageClassName: args.storageClassName,
        resources: { requests: { storage: '10Gi' } },
      },
    },

    // everything nixie knows is on it, so it outlives the stack until somebody deletes it by hand
    { ...opts, retainOnDelete: true },
  );

  const install = new batch.v1.Job(
    'nixie-install',
    {
      metadata: { name: 'nixie-install', namespace: args.namespace },
      spec: buildInstallSpec({
        image: args.image,
        secret: secrets.metadata.name,
        claim: claim.metadata.name,
      }),
    },

    // a new release or a new secret would otherwise start the job again, on a claim that holds a store
    { ...opts, ignoreChanges: ['spec'] },
  );

  return { claim: claim.metadata.name, install };
}

function createConfig(args: NixieArgs, opts: CustomResourceOptions): Input<string> {
  const { origin: _, ...otherSettings } = args.settings ?? {};
  const settings = all({ origin: args.origin, ...otherSettings });

  const config = new core.v1.ConfigMap(
    'nixie-config',
    {
      metadata: { namespace: args.namespace },
      data: {
        [CONFIG_FILE]: settings.apply((values) =>
          buildConfigText(values, Object.keys(args.secretFiles ?? {}), args),
        ),
      },
    },
    opts,
  );

  return config.metadata.name;
}

interface BackupParts {
  readonly claim: Input<string>;
  readonly statefulSet: apps.v1.StatefulSet;
  readonly childOptions: CustomResourceOptions;
}

// The Secret takes a fixed name, because a restore names it.
function createBackup(
  args: NixieArgs,
  backup: NixieBackupArgs,
  parts: BackupParts,
): batch.v1.CronJob {
  const env = new core.v1.Secret(
    'nixie-backup',
    {
      metadata: { name: 'nixie-backup', namespace: args.namespace },

      // Left out when empty, for the same reason as in nixie's own Secret.
      ...(Object.keys(backup.environment).length === 0
        ? {}
        : { stringData: secret(all(backup.environment)) }),
    },
    parts.childOptions,
  );

  const script =
    backup.script === undefined
      ? null
      : new core.v1.ConfigMap(
          'nixie-backup-script',
          { metadata: { namespace: args.namespace }, data: { 'backup.sh': backup.script } },
          parts.childOptions,
        );

  return new batch.v1.CronJob(
    'nixie-backup',
    {
      metadata: { name: 'nixie-backup', namespace: args.namespace },
      spec: {
        schedule: backup.schedule ?? '*/5 * * * *',
        timeZone: backup.timeZone ?? 'Etc/UTC',
        concurrencyPolicy: 'Forbid',
        jobTemplate: {
          spec: buildBackupSpec({
            image: pickBackupImage(backup.image, RELEASE_BACKUP_IMAGE),
            claim: parts.claim,
            envSecret: env.metadata.name,
            pullSecret: backup.pullSecret,
            scriptConfigMap: script === null ? null : script.metadata.name,
          }),
        },
      },
    },
    {
      ...parts.childOptions,
      dependsOn: mergeDependsOn([parts.statefulSet], args.dependsOn),
    },
  );
}
