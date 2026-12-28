import type { types } from '@pulumi/kubernetes';
import type { Input } from '@pulumi/pulumi';
import { BACKUP_FOLDER, FILES_FOLDER, NIXIE_LABELS } from '../constants.ts';
import { buildFoldersContainer, buildLockedDownContext, buildPodBase } from './build-pod-base.ts';

export interface BackupSpecInputs {
  readonly image: Input<string>;
  readonly claim: Input<string>;
  readonly envSecret: Input<string>;
  readonly pullSecret: Input<string> | undefined;

  // the ConfigMap that holds a script to run in place of the image's own job
  readonly scriptConfigMap: Input<string> | null;
}

export function buildBackupSpec(inputs: BackupSpecInputs): types.input.batch.v1.JobSpec {
  return {
    // the next run on the schedule tries again
    backoffLimit: 0,
    template: {
      spec: {
        ...buildPodBase(),
        restartPolicy: 'Never',

        // the claim is on one node at a time, so the job must run on nixie's
        affinity: {
          podAffinity: {
            requiredDuringSchedulingIgnoredDuringExecution: [
              {
                labelSelector: { matchLabels: NIXIE_LABELS },
                topologyKey: 'kubernetes.io/hostname',
              },
            ],
          },
        },
        ...(inputs.pullSecret === undefined
          ? {}
          : { imagePullSecrets: [{ name: inputs.pullSecret }] }),
        initContainers:
          inputs.scriptConfigMap === null ? [] : [buildFoldersContainer(inputs.image)],
        containers: [
          inputs.scriptConfigMap === null
            ? buildJobContainer(inputs)
            : buildScriptContainer(inputs),
        ],
        volumes: [
          { name: 'data', persistentVolumeClaim: { claimName: inputs.claim } },
          { name: 'tmp', emptyDir: {} },
          ...(inputs.scriptConfigMap === null
            ? []
            : [{ name: 'script', configMap: { name: inputs.scriptConfigMap } }]),
        ],
      },
    },
  };
}

// The image's own job reaches the two folders it ships, and never the store beside them.
function buildJobContainer(inputs: BackupSpecInputs): types.input.core.v1.Container {
  return {
    ...buildContainerBase(inputs),
    args: ['run'],
    volumeMounts: [
      { name: 'data', mountPath: '/backup', subPath: BACKUP_FOLDER },
      { name: 'data', mountPath: '/files', subPath: FILES_FOLDER, readOnly: true },
      { name: 'tmp', mountPath: '/tmp' },
    ],
  };
}

function buildContainerBase(inputs: BackupSpecInputs): types.input.core.v1.Container {
  return {
    name: 'backup',
    image: inputs.image,
    envFrom: [{ secretRef: { name: inputs.envSecret } }],
    securityContext: buildLockedDownContext(),

    // restic holds the index of a repository in memory
    resources: { requests: { cpu: '50m', memory: '128Mi' }, limits: { memory: '512Mi' } },
  };
}

const SCRIPT_FOLDER = '/opt/nixie-backup';
const STATE_PATH = '/state';

function buildScriptContainer(inputs: BackupSpecInputs): types.input.core.v1.Container {
  return {
    ...buildContainerBase(inputs),
    command: ['/bin/sh', `${SCRIPT_FOLDER}/backup.sh`],
    args: ['backup'],
    env: [{ name: 'STATE_DIR', value: STATE_PATH }],
    volumeMounts: [
      { name: 'data', mountPath: STATE_PATH },
      { name: 'script', mountPath: SCRIPT_FOLDER, readOnly: true },
      { name: 'tmp', mountPath: '/tmp' },
    ],
  };
}
