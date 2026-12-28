import { expect, mock, onTestFinished, test } from 'bun:test';
import { core } from '@pulumi/kubernetes';
import type { ResourceTransformation } from '@pulumi/pulumi';
import { output, runtime } from '@pulumi/pulumi';
import { createNixie } from './create-nixie.ts';
import { buildChildURN } from './test-utils/build-child-urn.ts';
import { buildStubResourceMocks } from './test-utils/build-stub-resource-mocks.ts';
import { buildTestNixieArgs } from './test-utils/build-test-nixie-args.ts';
import { readURN } from './test-utils/read-urn.ts';
import { recordDependencies } from './test-utils/record-dependencies.ts';

async function setupTest() {
  const stub = buildStubResourceMocks();

  await runtime.setMocks(stub.mocks, 'assistant', 'test');

  onTestFinished(() => {
    runtime.resetOptions('', '', -1, '', '', false, '');
  });

  return { stub };
}

test('it registers one nixie on the claim, the settings and the secrets it creates', async () => {
  const ctx = await setupTest();

  createNixie('nixie', buildTestNixieArgs());

  const lockedDown = {
    allowPrivilegeEscalation: false,
    readOnlyRootFilesystem: true,
    capabilities: { drop: ['ALL'] },
  };

  const image = `ghcr.io/example/nixie:1.2.3@sha256:${'1'.repeat(64)}`;

  const statefulSet = await ctx.stub.whenRegistered('kubernetes:apps/v1:StatefulSet::nixie');

  expect(statefulSet).toStrictEqual({
    apiVersion: 'apps/v1',
    kind: 'StatefulSet',
    metadata: { name: 'nixie', namespace: 'assistant' },
    spec: {
      replicas: 1,
      updateStrategy: { type: 'RollingUpdate' },
      podManagementPolicy: 'Parallel',
      serviceName: 'nixie',
      selector: { matchLabels: { app: 'nixie' } },
      template: {
        metadata: { labels: { app: 'nixie' } },
        spec: {
          automountServiceAccountToken: false,
          enableServiceLinks: false,
          terminationGracePeriodSeconds: 60,
          securityContext: {
            runAsNonRoot: true,
            runAsUser: 10_001,
            runAsGroup: 10_001,
            fsGroup: 10_001,
            fsGroupChangePolicy: 'OnRootMismatch',
            seccompProfile: { type: 'RuntimeDefault' },
          },
          initContainers: [
            {
              name: 'folders',
              image,
              command: ['mkdir', '-p', '-m', '0700', '/data/files', '/data/backup'],
              volumeMounts: [{ name: 'data', mountPath: '/data' }],
              securityContext: lockedDown,
              resources: { requests: { cpu: '10m', memory: '16Mi' }, limits: { memory: '32Mi' } },
            },
          ],
          containers: [
            {
              name: 'nixie',
              image,
              ports: [{ name: 'http', containerPort: 8080 }],
              env: [
                { name: 'NIXIE_CONFIG_PATH', value: '/etc/nixie/config.yaml' },
                { name: 'NIXIE_PORT', value: '8080' },
                { name: 'NIXIE_LISTEN', value: '0.0.0.0' },
                { name: 'NIXIE_FILES_DIR', value: '/data/files' },
                { name: 'NIXIE_REQUEST_COPIES_DIR', value: '/data/request-copies' },
                { name: 'NIXIE_BACKUP_DIR', value: '/data/backup' },
              ],
              startupProbe: {
                httpGet: { path: '/health/live', port: 'http' },
                periodSeconds: 5,
                timeoutSeconds: 10,
                failureThreshold: 60,
              },
              livenessProbe: {
                httpGet: { path: '/health/live', port: 'http' },
                periodSeconds: 30,
                timeoutSeconds: 10,
                failureThreshold: 3,
              },
              readinessProbe: {
                httpGet: { path: '/health/ready', port: 'http' },
                periodSeconds: 10,
                timeoutSeconds: 5,
                failureThreshold: 3,
              },
              volumeMounts: [
                { name: 'data', mountPath: '/data' },
                { name: 'config', mountPath: '/etc/nixie', readOnly: true },
                { name: 'secrets', mountPath: '/run/secrets', readOnly: true },
                { name: 'tmp', mountPath: '/tmp' },
              ],
              securityContext: lockedDown,
              resources: { requests: { cpu: '100m', memory: '256Mi' }, limits: { memory: '1Gi' } },
            },
          ],
          volumes: [
            { name: 'data', persistentVolumeClaim: { claimName: 'nixie-data' } },
            { name: 'config', configMap: { name: 'nixie-config-0a1b2c3d' } },
            {
              name: 'secrets',
              secret: { secretName: 'nixie-secrets-0a1b2c3d', defaultMode: 0o440 },
            },
            { name: 'tmp', emptyDir: {} },
          ],
        },
      },
    },
  });
});

test("it registers the Service that selects nixie's pod", async () => {
  const ctx = await setupTest();

  createNixie('nixie', buildTestNixieArgs());

  const service = await ctx.stub.whenRegistered('kubernetes:core/v1:Service::nixie');

  expect(service).toStrictEqual({
    apiVersion: 'v1',
    kind: 'Service',
    metadata: {
      name: 'nixie',
      namespace: 'assistant',
      annotations: { 'pulumi.com/skipAwait': 'true' },
    },
    spec: {
      selector: { app: 'nixie' },
      ports: [{ name: 'http', port: 8080, targetPort: 'http' }],
    },
  });
});

test('it writes the settings and the paths of the secret files into a config.yaml that Pulumi names', async () => {
  const ctx = await setupTest();

  createNixie('nixie', buildTestNixieArgs());

  const config = await ctx.stub.whenRegistered('kubernetes:core/v1:ConfigMap::nixie-config');

  expect(config).toStrictEqual({
    apiVersion: 'v1',
    kind: 'ConfigMap',
    metadata: { namespace: 'assistant' },
    data: {
      'config.yaml': [
        '"origin": "https://nixie.example.com"',
        '"owner_zone": "Europe/Lisbon"',
        '"impd_token_path": "/run/secrets/impd-token"',
        '',
      ].join('\n'),
    },
  });
});

test('it registers the root key and each secret file as a secret', async () => {
  const ctx = await setupTest();

  createNixie('nixie', buildTestNixieArgs());

  const secrets = await ctx.stub.whenRegistered('kubernetes:core/v1:Secret::nixie-secrets');

  expect(secrets).toStrictEqual({
    apiVersion: 'v1',
    kind: 'Secret',
    metadata: { namespace: 'assistant' },
    data: {
      [runtime.specialSigKey]: runtime.specialSecretSig,
      value: { 'nixie-root-key': Buffer.alloc(32, 7).toString('base64') },
    },
    stringData: {
      [runtime.specialSigKey]: runtime.specialSecretSig,
      value: { 'impd-token': 'an invented token' },
    },
  });
});

test('it writes tool overrides and mounts a model key from settings Pulumi resolves', async () => {
  const ctx = await setupTest();

  createNixie('nixie', {
    ...buildTestNixieArgs(),
    settings: {
      home_models: output([{ id: 'attic', model: 'moss-7b' }]),
      mcp_tool_overrides: output({
        'postbox.send': {
          changes_data: true,
          destinations: { recipient: 'address' },
          content: ['subject', 'body'],
          check: null,
        },
      }),
    },
    secretFiles: { 'home_models.attic.key_path': 'an invented key' },
  });

  const config = await ctx.stub.whenRegistered('kubernetes:core/v1:ConfigMap::nixie-config');
  const secrets = await ctx.stub.whenRegistered('kubernetes:core/v1:Secret::nixie-secrets');

  expect([config, secrets]).toMatchObject([
    {
      data: {
        'config.yaml': [
          '"origin": "https://nixie.example.com"',
          '"home_models": [{"id":"attic","model":"moss-7b","key_path":"/run/secrets/home-models.attic.key"}]',
          '"mcp_tool_overrides": {"postbox.send":{"changes_data":true,"destinations":{"recipient":"address"},"content":["subject","body"],"check":null}}',
          '',
        ].join('\n'),
      },
    },
    { stringData: { value: { 'home-models.attic.key': 'an invented key' } } },
  ]);
});

test('it refuses a second origin before registering resources', async () => {
  await setupTest();

  expect(() =>
    createNixie('nixie', {
      ...buildTestNixieArgs(),
      settings: { origin: output('https://other.example.org') },
    }),
  ).toThrowWithMessage(
    Error,
    "settings can't take origin: give origin only as a component argument",
  );
});

test('it refuses a secret file whose key names no setting', async () => {
  await setupTest();

  expect(() =>
    createNixie('nixie', {
      ...buildTestNixieArgs(),
      secretFiles: { 'home_models.attic': 'an invented key' },
    }),
  ).toThrow("secretFiles can't take home_models.attic:");
});

test.each([undefined, {}])(
  'it registers the root key alone for the secret files %j',
  async (secretFiles) => {
    const ctx = await setupTest();

    const { secretFiles: _, ...args } = buildTestNixieArgs();

    createNixie('nixie', { ...args, ...(secretFiles === undefined ? {} : { secretFiles }) });

    const secrets = await ctx.stub.whenRegistered('kubernetes:core/v1:Secret::nixie-secrets');

    expect(secrets).toStrictEqual({
      apiVersion: 'v1',
      kind: 'Secret',
      metadata: { namespace: 'assistant' },
      data: {
        [runtime.specialSigKey]: runtime.specialSecretSig,
        value: { 'nixie-root-key': Buffer.alloc(32, 7).toString('base64') },
      },
    });
  },
);

test('it registers a backup Secret with no values for a script that needs none', async () => {
  const ctx = await setupTest();

  createNixie('nixie', {
    ...buildTestNixieArgs(),
    backup: { image: 'ghcr.io/example/backup:1.0.0', script: 'echo backup', environment: {} },
  });

  const env = await ctx.stub.whenRegistered('kubernetes:core/v1:Secret::nixie-backup');

  expect(env).toStrictEqual({
    apiVersion: 'v1',
    kind: 'Secret',
    metadata: { name: 'nixie-backup', namespace: 'assistant' },
  });
});

test('it installs on a claim that outlives the stack, and never again for a new release', async () => {
  const ctx = await setupTest();

  const transformation = mock<ResourceTransformation>();

  createNixie('nixie', buildTestNixieArgs(), { transformations: [transformation] });

  const claim = await ctx.stub.whenRegistered(
    'kubernetes:core/v1:PersistentVolumeClaim::nixie-data',
  );

  await ctx.stub.whenRegistered('kubernetes:batch/v1:Job::nixie-install');

  expect(claim['spec']).toStrictEqual({
    accessModes: ['ReadWriteOnce'],
    storageClassName: 'local-retain',
    resources: { requests: { storage: '10Gi' } },
  });

  expect(
    transformation.mock.calls
      .map(([args]) => args)
      .filter((args) => ['nixie-data', 'nixie-install'].includes(args.name))
      .map((args) => ({
        name: args.name,
        retainOnDelete: args.opts.retainOnDelete,
        ignoreChanges: 'ignoreChanges' in args.opts ? args.opts.ignoreChanges : undefined,
      })),
  ).toStrictEqual([
    { name: 'nixie-data', retainOnDelete: true, ignoreChanges: undefined },
    { name: 'nixie-install', retainOnDelete: undefined, ignoreChanges: ['spec'] },
  ]);
});

test('it makes no claim and installs nothing on a claim that already holds a store', async () => {
  const ctx = await setupTest();

  const transformation = mock<ResourceTransformation>();

  createNixie(
    'nixie',
    { ...buildTestNixieArgs(), claimName: 'restored-data' },
    { transformations: [transformation] },
  );

  const statefulSet = await ctx.stub.whenRegistered('kubernetes:apps/v1:StatefulSet::nixie');

  expect(statefulSet).toHaveProperty('spec.template.spec.volumes[0]', {
    name: 'data',
    persistentVolumeClaim: { claimName: 'restored-data' },
  });

  expect(transformation.mock.calls.map(([args]) => args.name)).not.toIncludeAnyMembers([
    'nixie-data',
    'nixie-install',
  ]);
});

test("it runs the backup job on nixie's node every 5 minutes, one at a time, on the two folders alone", async () => {
  const ctx = await setupTest();

  createNixie('nixie', buildTestNixieArgs());

  const cronJob = await ctx.stub.whenRegistered('kubernetes:batch/v1:CronJob::nixie-backup');

  expect(cronJob).toMatchObject({
    spec: {
      schedule: '*/5 * * * *',
      timeZone: 'Etc/UTC',
      concurrencyPolicy: 'Forbid',
      jobTemplate: {
        spec: {
          backoffLimit: 0,
          template: {
            spec: {
              restartPolicy: 'Never',
              enableServiceLinks: false,
              initContainers: [],
              affinity: {
                podAffinity: {
                  requiredDuringSchedulingIgnoredDuringExecution: [
                    {
                      labelSelector: { matchLabels: { app: 'nixie' } },
                      topologyKey: 'kubernetes.io/hostname',
                    },
                  ],
                },
              },
              containers: [
                {
                  name: 'backup',
                  image: `ghcr.io/example/nixie-backup:1.2.3@sha256:${'3'.repeat(64)}`,
                  args: ['run'],
                  envFrom: [{ secretRef: { name: 'nixie-backup' } }],
                  volumeMounts: [
                    { name: 'data', mountPath: '/backup', subPath: 'backup' },
                    { name: 'data', mountPath: '/files', subPath: 'files', readOnly: true },
                    { name: 'tmp', mountPath: '/tmp' },
                  ],
                },
              ],
            },
          },
        },
      },
    },
  });
});

test("it runs a script of the deployment's own on the whole volume, on its own schedule", async () => {
  const ctx = await setupTest();

  createNixie('nixie', {
    ...buildTestNixieArgs(),
    backup: {
      image: 'ghcr.io/example/backup:1.0.0',
      pullSecret: 'registry-pull',
      script: '#!/bin/sh\necho backup\n',
      schedule: '30 2 * * *',
      timeZone: 'Europe/Oslo',
      environment: { RESTIC_REPOSITORY: 's3:https://backups.example.test/assistant' },
    },
  });

  const cronJob = await ctx.stub.whenRegistered('kubernetes:batch/v1:CronJob::nixie-backup');
  const script = await ctx.stub.whenRegistered('kubernetes:core/v1:ConfigMap::nixie-backup-script');

  expect(script['data']).toStrictEqual({ 'backup.sh': '#!/bin/sh\necho backup\n' });

  expect(cronJob).toMatchObject({
    spec: {
      schedule: '30 2 * * *',
      timeZone: 'Europe/Oslo',
      jobTemplate: {
        spec: {
          template: {
            spec: {
              imagePullSecrets: [{ name: 'registry-pull' }],
              initContainers: [
                {
                  name: 'folders',
                  command: ['mkdir', '-p', '-m', '0700', '/data/files', '/data/backup'],
                  volumeMounts: [{ name: 'data', mountPath: '/data' }],
                },
              ],
              containers: [
                {
                  command: ['/bin/sh', '/opt/nixie-backup/backup.sh'],
                  args: ['backup'],
                  env: [{ name: 'STATE_DIR', value: '/state' }],
                  volumeMounts: [
                    { name: 'data', mountPath: '/state' },
                    { name: 'script', mountPath: '/opt/nixie-backup', readOnly: true },
                    { name: 'tmp', mountPath: '/tmp' },
                  ],
                },
              ],
            },
          },
        },
      },
    },
  });
});

test("it keeps the storage's passwords out of nixie's pod, and nixie's secrets out of the backup job", async () => {
  const ctx = await setupTest();

  createNixie('nixie', buildTestNixieArgs());

  const statefulSet = await ctx.stub.whenRegistered('kubernetes:apps/v1:StatefulSet::nixie');
  const cronJob = await ctx.stub.whenRegistered('kubernetes:batch/v1:CronJob::nixie-backup');
  const env = await ctx.stub.whenRegistered('kubernetes:core/v1:Secret::nixie-backup');

  expect(env['stringData']).toStrictEqual({
    [runtime.specialSigKey]: runtime.specialSecretSig,
    value: { NIXIE_BACKUP_DATA_REPOSITORY: 's3:https://backups.example.test/data' },
  });

  expect(JSON.stringify(statefulSet)).not.toInclude('nixie-backup');
  expect(JSON.stringify(cronJob)).not.toInclude('nixie-secrets');
});

test('it registers no backup, and gives nixie no backup folder, when the deployment sets none', async () => {
  const ctx = await setupTest();

  const { backup: _, ...args } = buildTestNixieArgs();
  const transformation = mock<ResourceTransformation>();

  createNixie('nixie', args, { transformations: [transformation] });

  const statefulSet = await ctx.stub.whenRegistered('kubernetes:apps/v1:StatefulSet::nixie');

  expect(JSON.stringify(statefulSet)).not.toInclude('NIXIE_BACKUP_DIR');

  expect(transformation.mock.calls.map(([call]) => call.name)).toStrictEqual([
    'nixie',
    'nixie-secrets',
    'nixie-data',
    'nixie-install',
    'nixie',
    'nixie-config',
    'nixie',
  ]);
});

test("it waits 30 minutes for nixie's rollout, and parents each resource to the component", async () => {
  const ctx = await setupTest();

  const transformation = mock<ResourceTransformation>();
  const nixie = createNixie('nixie', buildTestNixieArgs(), { transformations: [transformation] });

  await ctx.stub.whenRegistered('kubernetes:batch/v1:CronJob::nixie-backup');

  const [component, ...children] = transformation.mock.calls.map(([args]) => args);

  expect(component?.type).toBe('heynixie:k8s:Nixie');

  expect(children.map((child) => child.opts.parent === nixie.component)).toStrictEqual(
    children.map(() => true),
  );

  expect(
    children
      .filter((child) => child.type === 'kubernetes:apps/v1:StatefulSet')
      .map((child) => child.opts.customTimeouts),
  ).toStrictEqual([{ create: '30m', update: '30m' }]);
});

test('it makes every resource, the component too, wait for the dependsOn it is given', async () => {
  const ctx = await setupTest();

  const prerequisite = new core.v1.ConfigMap('prerequisite');

  const prerequisiteURN = await readURN(prerequisite);

  const recorded = recordDependencies();

  createNixie('nixie', { ...buildTestNixieArgs(), dependsOn: prerequisite });

  await ctx.stub.whenRegistered('kubernetes:batch/v1:CronJob::nixie-backup');

  expect(recorded.all()).toHaveLength(9);
  expect(recorded.all()).toSatisfyAll((urns: string[]) => urns.includes(prerequisiteURN));
});

test('it makes nixie wait for each entry of a list, and for its own install', async () => {
  const ctx = await setupTest();

  const volume = new core.v1.ConfigMap('volume');
  const network = new core.v1.ConfigMap('network');

  const [volumeURN, networkURN] = await Promise.all([readURN(volume), readURN(network)]);

  const recorded = recordDependencies();

  createNixie('nixie', { ...buildTestNixieArgs(), dependsOn: [volume, network] });

  await ctx.stub.whenRegistered('kubernetes:batch/v1:CronJob::nixie-backup');

  expect(recorded.of('kubernetes:apps/v1:StatefulSet', 'nixie')).toIncludeAllMembers([
    buildChildURN('kubernetes:batch/v1:Job', 'nixie-install'),
    volumeURN,
    networkURN,
  ]);
});

test('it makes the component wait for nothing when it is given no dependsOn', async () => {
  const ctx = await setupTest();

  const recorded = recordDependencies();

  createNixie('nixie', buildTestNixieArgs());

  await ctx.stub.whenRegistered('kubernetes:batch/v1:CronJob::nixie-backup');

  expect(recorded.of('heynixie:k8s:Nixie', 'nixie')).toStrictEqual([]);

  expect(recorded.of('kubernetes:apps/v1:StatefulSet', 'nixie')).toIncludeAllMembers([
    buildChildURN('kubernetes:batch/v1:Job', 'nixie-install'),
  ]);
});

test("it keeps a resource's own dependencies when the dependsOn it is given is unknown", async () => {
  const ctx = await setupTest();

  // in a preview, a resource that the engine has not created yet has no ID
  await runtime.setMocks(
    {
      ...ctx.stub.mocks,
      newResource: async (args) => {
        const result = await ctx.stub.mocks.newResource(args);

        return args.name === 'prerequisite' ? { ...result, id: undefined } : result;
      },
    },
    'assistant',
    'test',
    true,
  );

  const recorded = recordDependencies();

  const prerequisite = new core.v1.ConfigMap('prerequisite');

  createNixie('nixie', {
    ...buildTestNixieArgs(),
    dependsOn: prerequisite.id.apply(() => prerequisite),
  });

  await ctx.stub.whenRegistered('kubernetes:batch/v1:CronJob::nixie-backup');

  const prerequisiteURN = await readURN(prerequisite);

  expect(recorded.of('kubernetes:apps/v1:StatefulSet', 'nixie')).toIncludeAllMembers([
    buildChildURN('kubernetes:batch/v1:Job', 'nixie-install'),
    prerequisiteURN,
  ]);

  expect(recorded.of('kubernetes:batch/v1:CronJob', 'nixie-backup')).toIncludeAllMembers([
    buildChildURN('kubernetes:apps/v1:StatefulSet', 'nixie'),
    prerequisiteURN,
  ]);
});
