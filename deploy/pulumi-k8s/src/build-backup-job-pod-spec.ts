import type { types } from '@pulumi/kubernetes';
import type { Input } from '@pulumi/pulumi';
import { nixieNodeAffinity } from './build-nixie-spec';

export interface BackupJobPodInputs {
  readonly image: Input<string>;
  readonly claim: string;
  readonly envSecret: string;
  readonly pullSecret: Input<string>;
}

// nixie stages its backup sets in this folder of its data volume
const stagingFolder = 'backup';

// The kubelet creates a missing subPath as root, which nixie's user cannot write, so an init
// container with no credentials creates the staging folder first, as nixie's user.
export function buildBackupJobPodSpec(inputs: BackupJobPodInputs): types.input.core.v1.PodSpec {
  return {
    // a rerun skips each set that holds a receipt, a failed one included, and exits 0, so a
    // restart would turn a failed job run into a success
    restartPolicy: 'Never',
    securityContext: {
      runAsNonRoot: true,
      runAsUser: 10_001,
      runAsGroup: 10_001,
      fsGroup: 10_001,
      seccompProfile: { type: 'RuntimeDefault' },
    },
    automountServiceAccountToken: false,
    affinity: nixieNodeAffinity,
    imagePullSecrets: [{ name: inputs.pullSecret }],
    initContainers: [
      {
        name: 'staging',
        image: inputs.image,
        command: ['mkdir', '-p', '-m', '0700', `/state/${stagingFolder}`],
        volumeMounts: [{ name: 'state', mountPath: '/state' }],
        resources: { requests: { cpu: '10m', memory: '16Mi' }, limits: { memory: '32Mi' } },
        securityContext: {
          allowPrivilegeEscalation: false,
          readOnlyRootFilesystem: true,
          capabilities: { drop: ['ALL'] },
        },
      },
    ],
    containers: [
      {
        name: 'backup',
        image: inputs.image,
        args: ['run'],
        env: [
          { name: 'NIXIE_BACKUP_STAGING_DIR', value: '/backup' },
          { name: 'HOME', value: '/tmp' },
        ],
        envFrom: [{ secretRef: { name: inputs.envSecret } }],
        volumeMounts: [
          { name: 'state', mountPath: '/backup', subPath: stagingFolder },
          { name: 'tmp', mountPath: '/tmp' },
        ],

        // restic's prune holds the repo's index in memory
        resources: { requests: { cpu: '50m', memory: '128Mi' }, limits: { memory: '512Mi' } },
        securityContext: {
          allowPrivilegeEscalation: false,
          readOnlyRootFilesystem: true,
          capabilities: { drop: ['ALL'] },
        },
      },
    ],
    volumes: [
      { name: 'state', persistentVolumeClaim: { claimName: inputs.claim } },
      { name: 'tmp', emptyDir: {} },
    ],
  };
}
