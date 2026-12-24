import type { types } from '@pulumi/kubernetes';
import type { Input } from '@pulumi/pulumi';

export const nixieLabels = { app: 'nixie' };

// A pod that mounts nixie's ReadWriteOnce data volume must run on nixie's node, or it stays pending
// on a cluster of more than one node.
export const nixieNodeAffinity: types.input.core.v1.Affinity = {
  podAffinity: {
    requiredDuringSchedulingIgnoredDuringExecution: [
      {
        labelSelector: { matchLabels: nixieLabels },
        topologyKey: 'kubernetes.io/hostname',
      },
    ],
  },
};

export interface NixieSpecInputs {
  readonly image: Input<string>;
  readonly serviceName: Input<string>;
  readonly configMap: Input<string>;
  readonly secret: Input<string>;
  readonly definitionsSecret: Input<string>;
  readonly definitionsRepository: string;
  readonly definitionsRef: Input<string>;
  readonly storageClassName: Input<string>;
}

export function buildNixieSpec(inputs: NixieSpecInputs): types.input.apps.v1.StatefulSetSpec {
  return {
    // SQLite takes one writer
    replicas: 1,

    // a StatefulSet's rolling update stops nixie-0 before it starts the new one, so two pods never
    // hold the database at once
    updateStrategy: { type: 'RollingUpdate' },

    // OrderedReady stops a rollout while nixie-0 is unready, so an apply that fixes it waits until
    // someone deletes the pod; with one replica, Parallel still stops nixie-0 before its replacement
    podManagementPolicy: 'Parallel',
    serviceName: inputs.serviceName,
    selector: { matchLabels: nixieLabels },
    template: {
      metadata: { labels: nixieLabels },
      spec: {
        // nixie never calls the Kubernetes API
        automountServiceAccountToken: false,

        // nixie's step grace, so a stop lets its steps in flight commit
        terminationGracePeriodSeconds: 60,

        // fsGroup is a supplementary group of both containers: git-sync reads its Secret and
        // nixie reads git-sync's checkout through it
        securityContext: {
          fsGroup: 10_001,
          runAsNonRoot: true,
          seccompProfile: { type: 'RuntimeDefault' },
        },
        volumes: [
          { name: 'config', configMap: { name: inputs.configMap } },
          { name: 'secrets', secret: { secretName: inputs.secret, defaultMode: 0o440 } },
          {
            name: 'definitions-key',
            secret: { secretName: inputs.definitionsSecret, defaultMode: 0o440 },
          },
          { name: 'definitions', emptyDir: {} },
          { name: 'tmp', emptyDir: {} },
          { name: 'git-sync-tmp', emptyDir: {} },
        ],
        containers: [
          buildNixieContainer(inputs.image),
          buildGitSyncContainer(inputs.definitionsRepository, inputs.definitionsRef),
        ],
      },
    },
    volumeClaimTemplates: [
      {
        metadata: { name: 'data' },
        spec: {
          accessModes: ['ReadWriteOnce'],
          storageClassName: inputs.storageClassName,
          resources: { requests: { storage: '10Gi' } },
        },
      },
    ],
  };
}

const lockedDown: types.input.core.v1.SecurityContext = {
  allowPrivilegeEscalation: false,
  readOnlyRootFilesystem: true,
  capabilities: { drop: ['ALL'] },
};

export const nixieAPIPort = 8080;
export const nixieSecretsFileKey = 'secrets.yaml';
export const nixieAgeKeyKey = 'age-key.txt';
export const nixieConfigKey = 'config.yaml';
const definitionsRoot = '/etc/nixie/definitions';

function buildNixieContainer(image: Input<string>): types.input.core.v1.Container {
  return {
    name: 'nixie',
    image,
    ports: [{ name: 'http', containerPort: nixieAPIPort }],

    // the image's user has no home, so sops finds the host's age identity only through this
    env: [{ name: 'SOPS_AGE_KEY_FILE', value: `/etc/nixie/age/${nixieAgeKeyKey}` }],

    // the health endpoint listens once migrations and the integrity check finish
    startupProbe: {
      httpGet: { path: '/health/live', port: nixieAPIPort },
      periodSeconds: 5,
      timeoutSeconds: 10,
      failureThreshold: 60,
    },

    // longer than the 8 s that nixie gives its database to answer, so a busy nixie is not restarted
    livenessProbe: {
      httpGet: { path: '/health/live', port: nixieAPIPort },
      periodSeconds: 30,
      timeoutSeconds: 10,
      failureThreshold: 3,
    },

    // nixie answers readiness from memory and reports a slow dependency as degraded with a 200, so
    // only a process that cannot serve fails it; 5 s rides out a host short of CPU
    readinessProbe: {
      httpGet: { path: '/health/ready', port: nixieAPIPort },
      periodSeconds: 10,
      timeoutSeconds: 5,
      failureThreshold: 3,
    },
    volumeMounts: [
      { name: 'data', mountPath: '/data' },
      {
        name: 'config',
        mountPath: `/etc/nixie/${nixieConfigKey}`,
        subPath: nixieConfigKey,
        readOnly: true,
      },
      {
        name: 'secrets',
        mountPath: `/etc/nixie/${nixieSecretsFileKey}`,
        subPath: nixieSecretsFileKey,
        readOnly: true,
      },
      {
        name: 'secrets',
        mountPath: `/etc/nixie/age/${nixieAgeKeyKey}`,
        subPath: nixieAgeKeyKey,
        readOnly: true,
      },
      { name: 'definitions', mountPath: definitionsRoot, readOnly: true },
      { name: 'tmp', mountPath: '/tmp' },
    ],
    securityContext: { ...lockedDown, runAsUser: 10_001, runAsGroup: 10_001 },
    resources: { requests: { cpu: '100m', memory: '256Mi' }, limits: { memory: '1Gi' } },
  };
}

export const definitionsDeployKeyKey = 'ssh';
export const definitionsKnownHostsKey = 'known_hosts';
const gitSyncPort = 8081;

const gitSyncImage =
  'registry.k8s.io/git-sync/git-sync:v4.7.1@sha256:c5e1976da735bf0b53979f079a07475d77174c51863cd084e928ff6074480717';

function buildGitSyncContainer(
  repository: string,
  ref: Input<string>,
): types.input.core.v1.Container {
  return {
    name: 'git-sync',
    image: gitSyncImage,
    env: [
      { name: 'GITSYNC_REPO', value: `ssh://git@ssh.github.com:443/${repository}.git` },
      { name: 'GITSYNC_REF', value: ref },
      { name: 'GITSYNC_ROOT', value: definitionsRoot },

      // nixie reads the `current` link, which git-sync swaps in one rename
      { name: 'GITSYNC_LINK', value: 'current' },
      { name: 'GITSYNC_PERIOD', value: '60s' },
      { name: 'GITSYNC_DEPTH', value: '1' },
      { name: 'GITSYNC_SSH_KEY_FILE', value: `/etc/git-secret/${definitionsDeployKeyKey}` },
      { name: 'GITSYNC_SSH_KNOWN_HOSTS', value: 'true' },
      {
        name: 'GITSYNC_SSH_KNOWN_HOSTS_FILE',
        value: `/etc/git-secret/${definitionsKnownHostsKey}`,
      },

      // a failed fetch retries in place, where the default would crash-loop the container
      { name: 'GITSYNC_MAX_FAILURES', value: '-1' },
      { name: 'GITSYNC_HTTP_BIND', value: `:${gitSyncPort}` },
      { name: 'GITSYNC_HTTP_METRICS', value: 'true' },
    ],
    ports: [{ name: 'git-sync', containerPort: gitSyncPort }],
    readinessProbe: { httpGet: { path: '/', port: 'git-sync' }, periodSeconds: 10 },
    volumeMounts: [
      { name: 'definitions', mountPath: definitionsRoot },
      { name: 'definitions-key', mountPath: '/etc/git-secret', readOnly: true },
      { name: 'git-sync-tmp', mountPath: '/tmp' },
    ],

    // the image's own user
    securityContext: { ...lockedDown, runAsUser: 65_533, runAsGroup: 65_533 },
    resources: { requests: { cpu: '10m', memory: '32Mi' }, limits: { memory: '128Mi' } },
  };
}
