// the package root, because Node's ESM loader and TypeScript's node16 resolution refuse the SDK's
// directory subpaths, which it ships with no exports map
import type { types } from '@pulumi/kubernetes';
import { apps, batch, core } from '@pulumi/kubernetes';
import type {
  ComponentResourceOptions,
  CustomResourceOptions,
  Input,
  Resource,
} from '@pulumi/pulumi';
import { ComponentResource, interpolate, rootStackResource, secret } from '@pulumi/pulumi';
import { buildBackupJobPodSpec } from './build-backup-job-pod-spec';
import { buildBackupPodSpec } from './build-backup-pod-spec';
import {
  buildNixieSpec,
  definitionsDeployKeyKey,
  definitionsKnownHostsKey,
  nixieAPIPort,
  nixieAgeKeyKey,
  nixieConfigKey,
  nixieLabels,
  nixieSecretsFileKey,
} from './build-nixie-spec';
import { buildNixieWebSpec, nixieWebLabels, nixieWebPort } from './build-nixie-web-spec';
import { buildServiceArgs } from './build-service-args';
import { pickBackupImage } from './pick-backup-image';
import { releaseBackupImage } from './release-backup-image';
import type { NixieArgs, NixieBackupArgs } from './types';

export interface Nixie {
  readonly component: ComponentResource;
  readonly api: core.v1.Service;
  readonly web: core.v1.Service;
  readonly statefulSet: apps.v1.StatefulSet;
}

// Pulumi waits for readiness, and nixie turns ready only once impd has pulled its sandbox images
// and booted the conversation imp, which a cold start takes longer than Pulumi's default wait
const rolloutTimeouts = { create: '30m', update: '30m' };

export function createNixie(
  name: string,
  args: NixieArgs,
  opts: ComponentResourceOptions = {},
): Nixie {
  const component = new ComponentResource(
    'heynixie:k8s:Nixie',
    name,
    {},
    withDependsOn(opts, args.dependsOn),
  );

  // each child keeps the name and the URN it has as a resource of the stack itself, so a stack
  // that declared these resources one by one moves onto the component with no replacement
  const childOptions: CustomResourceOptions = withDependsOn(
    { parent: component, aliases: [{ parent: rootStackResource }] },
    args.dependsOn,
  );

  const api = new core.v1.Service(
    'nixie',
    buildServiceArgs({
      name: 'nixie',
      namespace: args.namespace,
      labels: nixieLabels,
      port: nixieAPIPort,
    }),
    childOptions,
  );

  const statefulSet = new apps.v1.StatefulSet(
    'nixie',
    {
      metadata: { name: 'nixie', namespace: args.namespace },
      spec: buildNixieSpec({
        image: args.image,
        serviceName: api.metadata.name,
        configMap: createConfig(args, childOptions),
        secret: createSecrets(args, childOptions),
        definitionsSecret: createDefinitionsKey(args, childOptions),
        definitionsRepository: args.definitions.repository,
        definitionsRef: args.definitions.ref,
        storageClassName: args.storageClassName,
      }),
    },
    { ...childOptions, customTimeouts: rolloutTimeouts },
  );

  const web = new core.v1.Service(
    'nixie-web',
    buildServiceArgs({
      name: 'nixie-web',
      namespace: args.namespace,
      labels: nixieWebLabels,
      port: nixieWebPort,
    }),
    childOptions,
  );

  // after nixie, so a first deploy starts the API before the client that calls it
  createWebDeployment(args, api, {
    ...childOptions,
    dependsOn: mergeDependsOn([statefulSet], childOptions.dependsOn),
    customTimeouts: rolloutTimeouts,
  });

  if (args.backup !== undefined) {
    createBackupJob(args.namespace, args.backup, statefulSet, childOptions);
  }

  return { component, api, web, statefulSet };
}

function withDependsOn<Options extends CustomResourceOptions | ComponentResourceOptions>(
  opts: Options,
  caller: CustomResourceOptions['dependsOn'],
): Options {
  if (caller === undefined) {
    return opts;
  }

  return { ...opts, dependsOn: mergeDependsOn(opts.dependsOn ?? [], caller) };
}

// the caller's entries go in after the resource's own, each as its own entry, so Pulumi's
// flattening keeps the resource's own when the caller's is an Output that is still unknown
function mergeDependsOn(
  own: NonNullable<CustomResourceOptions['dependsOn']>,
  caller: CustomResourceOptions['dependsOn'],
): NonNullable<CustomResourceOptions['dependsOn']> {
  if (caller === undefined) {
    return own;
  }

  return [...toEntries(own), ...toEntries(caller)];
}

function toEntries(dependsOn: NonNullable<CustomResourceOptions['dependsOn']>): Input<Resource>[] {
  if (Array.isArray(dependsOn)) {
    return dependsOn;
  }

  // an Output or a Promise of a list is one entry here, and Pulumi flattens it
  if (isEntry(dependsOn)) {
    return [dependsOn];
  }

  throw new Error('dependsOn is neither a list nor an entry');
}

function isEntry(
  dependsOn: NonNullable<CustomResourceOptions['dependsOn']>,
): dependsOn is Input<Resource> {
  return !Array.isArray(dependsOn);
}

// The ConfigMap and the Secrets take no fixed name: Pulumi replaces each on a change, so the
// StatefulSet rolls and nixie reads the change at its next start.
function createConfig(args: NixieArgs, opts: CustomResourceOptions): Input<string> {
  const config = new core.v1.ConfigMap(
    'nixie-config',
    { metadata: { namespace: args.namespace }, data: { [nixieConfigKey]: args.config } },
    opts,
  );

  return config.metadata.name;
}

function createSecrets(args: NixieArgs, opts: CustomResourceOptions): Input<string> {
  const secrets = new core.v1.Secret(
    'nixie-secrets',
    {
      metadata: { namespace: args.namespace },
      stringData: {
        // the sops file is encrypted already; the age identity beside it is the secret
        [nixieSecretsFileKey]: args.secretsFile,
        [nixieAgeKeyKey]: secret(args.ageKey),
      },
    },
    opts,
  );

  return secrets.metadata.name;
}

// from https://api.github.com/meta (ssh_keys). git-sync reaches GitHub's SSH on 443, because a host
// may block outbound port 22, and GitHub serves the same key there
const githubKnownHosts =
  '[ssh.github.com]:443 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl\n';

function createDefinitionsKey(args: NixieArgs, opts: CustomResourceOptions): Input<string> {
  const key = new core.v1.Secret(
    'nixie-definitions-key',
    {
      metadata: { namespace: args.namespace },
      stringData: {
        // OpenSSH refuses a private key without its final newline
        [definitionsDeployKeyKey]: secret(args.definitions.deployKey).apply(
          (value) => `${value.trimEnd()}\n`,
        ),
        [definitionsKnownHostsKey]: githubKnownHosts,
      },
    },
    opts,
  );

  return key.metadata.name;
}

function createWebDeployment(
  args: NixieArgs,
  api: core.v1.Service,
  opts: CustomResourceOptions,
): apps.v1.Deployment {
  return new apps.v1.Deployment(
    'nixie-web',
    {
      metadata: { name: 'nixie-web', namespace: args.namespace },
      spec: buildNixieWebSpec({
        image: args.web.image,
        apiURL: interpolate`http://${api.metadata.name}:${nixieAPIPort}`,
      }),
    },
    opts,
  );
}

// fixed names, unlike nixie's own ConfigMap and Secrets, because a restore Job's YAML names them
const backupScriptConfigMap = 'nixie-backup-script';
const backupEnvSecret = 'nixie-backup';

// the StatefulSet's claim on its one pod; ReadWriteOnce lets the job mount it beside nixie when
// both run on one node
const dataClaim = 'data-nixie-0';

function createBackupJob(
  namespace: Input<string>,
  backup: NixieBackupArgs,
  statefulSet: apps.v1.StatefulSet,
  opts: CustomResourceOptions,
): batch.v1.CronJob {
  const env = new core.v1.Secret(
    'nixie-backup',
    {
      metadata: { name: backupEnvSecret, namespace },
      stringData: backup.environment,
    },
    opts,
  );

  const image = pickBackupImage(backup.image, releaseBackupImage);

  // Pulumi updates the script in place, and the CronJob's next run reads it
  const script =
    backup.script === undefined
      ? null
      : new core.v1.ConfigMap(
          'nixie-backup-script',
          {
            metadata: { name: backupScriptConfigMap, namespace },
            data: { 'backup.sh': backup.script },
          },
          opts,
        );

  const jobSpec: types.input.batch.v1.JobSpec =
    script === null
      ? {
          // a new pod skips the failed set for its receipt and exits 0, so a retry would end the
          // Job as a success
          backoffLimit: 0,
          template: {
            spec: buildBackupJobPodSpec({
              image,
              claim: dataClaim,
              envSecret: backupEnvSecret,
              pullSecret: backup.pullSecret,
            }),
          },
        }
      : {
          backoffLimit: 2,
          template: {
            spec: buildBackupPodSpec({
              image,
              claim: dataClaim,
              scriptConfigMap: backupScriptConfigMap,
              envSecret: backupEnvSecret,
              pullSecret: backup.pullSecret,
            }),
          },
        };

  const ownDependencies = script === null ? [env, statefulSet] : [env, script, statefulSet];

  return new batch.v1.CronJob(
    'nixie-backup',
    {
      metadata: { name: 'nixie-backup', namespace },
      spec: {
        schedule: backup.schedule ?? '*/5 * * * *',
        timeZone: backup.timeZone ?? 'Etc/UTC',
        suspend: false,
        concurrencyPolicy: 'Forbid',
        jobTemplate: { spec: jobSpec },
      },
    },
    { ...opts, dependsOn: mergeDependsOn(ownDependencies, opts.dependsOn) },
  );
}
