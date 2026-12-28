import type { types } from '@pulumi/kubernetes';
import type { Input } from '@pulumi/pulumi';
import {
  BACKUP_FOLDER,
  CONFIG_FILE,
  CONFIG_FOLDER,
  DATA_PATH,
  FILES_FOLDER,
  NIXIE_LABELS,
  NIXIE_PORT,
  SECRETS_PATH,
} from '../constants.ts';
import { buildFoldersContainer, buildLockedDownContext, buildPodBase } from './build-pod-base.ts';

export interface NixieSpecInputs {
  readonly image: Input<string>;
  readonly serviceName: Input<string>;
  readonly configMap: Input<string>;
  readonly secret: Input<string>;
  readonly claim: Input<string>;
  readonly hasBackup: boolean;
}

export function buildNixieSpec(inputs: NixieSpecInputs): types.input.apps.v1.StatefulSetSpec {
  return {
    // one process writes the store
    replicas: 1,

    // a rolling update stops nixie-0 before it starts the new one
    updateStrategy: { type: 'RollingUpdate' },

    // OrderedReady stops a rollout while nixie-0 is unready, so a change that fixes it waits until
    // someone deletes the pod; with one replica, Parallel still stops nixie-0 before its replacement
    podManagementPolicy: 'Parallel',
    serviceName: inputs.serviceName,
    selector: { matchLabels: NIXIE_LABELS },
    template: {
      metadata: { labels: NIXIE_LABELS },
      spec: {
        ...buildPodBase(),

        // longer than nixie's own 30 seconds, so a stop lets the steps under way commit
        terminationGracePeriodSeconds: 60,
        initContainers: [buildFoldersContainer(inputs.image)],
        containers: [buildNixieContainer(inputs.image, inputs.hasBackup)],
        volumes: [
          { name: 'data', persistentVolumeClaim: { claimName: inputs.claim } },
          { name: 'config', configMap: { name: inputs.configMap } },
          { name: 'secrets', secret: { secretName: inputs.secret, defaultMode: 0o440 } },

          // SQLite saves pages in /tmp while rebuilding a projection. Its journal can span gigabytes.
          { name: 'tmp', emptyDir: {} },
        ],
      },
    },
  };
}

function buildNixieContainer(
  image: Input<string>,
  hasBackup: boolean,
): types.input.core.v1.Container {
  const env = [
    { name: 'NIXIE_CONFIG_PATH', value: `${CONFIG_FOLDER}/${CONFIG_FILE}` },
    { name: 'NIXIE_PORT', value: String(NIXIE_PORT) },
    { name: 'NIXIE_LISTEN', value: '0.0.0.0' },
    { name: 'NIXIE_FILES_DIR', value: `${DATA_PATH}/${FILES_FOLDER}` },

    // no backup takes this folder
    { name: 'NIXIE_REQUEST_COPIES_DIR', value: `${DATA_PATH}/request-copies` },
  ];

  // nixie reports itself degraded when nobody collects its backups
  const backupEnv = { name: 'NIXIE_BACKUP_DIR', value: `${DATA_PATH}/${BACKUP_FOLDER}` };

  return {
    name: 'nixie',
    image,
    ports: [{ name: 'http', containerPort: NIXIE_PORT }],
    env: hasBackup ? [...env, backupEnv] : env,

    // nixie answers this while it upgrades its store, so nothing restarts it in the middle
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

    // a degraded nixie answers 200, so only one that can't serve fails this
    readinessProbe: {
      httpGet: { path: '/health/ready', port: 'http' },
      periodSeconds: 10,
      timeoutSeconds: 5,
      failureThreshold: 3,
    },
    volumeMounts: [
      { name: 'data', mountPath: DATA_PATH },
      { name: 'config', mountPath: CONFIG_FOLDER, readOnly: true },
      { name: 'secrets', mountPath: SECRETS_PATH, readOnly: true },
      { name: 'tmp', mountPath: '/tmp' },
    ],
    securityContext: buildLockedDownContext(),
    resources: { requests: { cpu: '100m', memory: '256Mi' }, limits: { memory: '1Gi' } },
  };
}
