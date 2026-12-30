import { apps, batch, core } from '@pulumi/kubernetes';
import type { ComponentResourceOptions, CustomResourceOptions, Input } from '@pulumi/pulumi';
import { ComponentResource, all, secret } from '@pulumi/pulumi';
import { CONFIG_FILE, NIXIE_LABELS, NIXIE_PORT, ROOT_KEY_FILE } from './constants.ts';
import { mergeDependsOn } from './merge-depends-on.ts';
import { buildInstallSpec } from './pods/build-install-spec.ts';
import { buildNixieSpec } from './pods/build-nixie-spec.ts';
import { assertSecretFileKeys } from './settings/assert-secret-file-keys.ts';
import { buildConfigText } from './settings/build-config-text.ts';
import { buildSecretFileName } from './settings/build-secret-file-name.ts';
import type { NixieArgs } from './types.ts';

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

  // Bun and Node check no types, so a program that still asks for a backup job would lose it unseen.
  if ('backup' in args && args.backup !== undefined) {
    throw new Error(
      "createNixie can't take backup: it runs no backup job. Schedule `nixie backup` and copy its backups off the volume yourself, and save the values in the nixie-backup Secret, which the next update deletes. Then leave backup out",
    );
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
      }),
    },
    {
      ...childOptions,
      dependsOn: mergeDependsOn(ownDependencies, args.dependsOn),
      customTimeouts: ROLLOUT_TIMEOUTS,
    },
  );

  return { component, service, statefulSet };
}

// Replacements have generated names, so changes to files read at startup roll the StatefulSet.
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
    { ...opts, replaceOnChanges: ['data', 'stringData'] },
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
    { ...opts, replaceOnChanges: ['data'] },
  );

  return config.metadata.name;
}
