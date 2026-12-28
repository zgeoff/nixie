import type { types } from '@pulumi/kubernetes';
import type { Input } from '@pulumi/pulumi';
import { BACKUP_FOLDER, DATA_PATH, FILES_FOLDER, NIXIE_USER_ID } from '../constants.ts';

// What every pod of the component has: nixie's user, no access to the Kubernetes API, and none of the
// variables that Kubernetes adds for each service, such as a NIXIE_PORT that nixie can't read.
export function buildPodBase() {
  return {
    automountServiceAccountToken: false,
    enableServiceLinks: false,
    securityContext: {
      runAsNonRoot: true,
      runAsUser: NIXIE_USER_ID,
      runAsGroup: NIXIE_USER_ID,
      fsGroup: NIXIE_USER_ID,

      // a pod of a large store starts without a change of the group of each file
      fsGroupChangePolicy: 'OnRootMismatch',
      seccompProfile: { type: 'RuntimeDefault' },
    },
  } satisfies Partial<types.input.core.v1.PodSpec>;
}

export function buildLockedDownContext(): types.input.core.v1.SecurityContext {
  return {
    allowPrivilegeEscalation: false,
    readOnlyRootFilesystem: true,
    capabilities: { drop: ['ALL'] },
  };
}

// Makes the folder of nixie's files, and the one for the backups you make with
// `nixie backup --to /data/backup/<name>`. A folder that is there keeps what it holds.
export function buildFoldersContainer(image: Input<string>): types.input.core.v1.Container {
  return {
    name: 'folders',
    image,
    command: [
      'mkdir',
      '-p',
      '-m',
      '0700',
      `${DATA_PATH}/${FILES_FOLDER}`,
      `${DATA_PATH}/${BACKUP_FOLDER}`,
    ],
    volumeMounts: [{ name: 'data', mountPath: DATA_PATH }],
    securityContext: buildLockedDownContext(),
    resources: { requests: { cpu: '10m', memory: '16Mi' }, limits: { memory: '32Mi' } },
  };
}
