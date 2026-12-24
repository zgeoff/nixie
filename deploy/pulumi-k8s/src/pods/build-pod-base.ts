import type { types } from '@pulumi/kubernetes';
import type { Input } from '@pulumi/pulumi';
import { BACKUP_FOLDER, DATA_PATH, FILES_FOLDER, NIXIE_USER_ID } from '../constants.ts';

// What every pod of the component has: nixie's user, no access to the Kubernetes API, and none of the
// variables that Kubernetes adds for each service, such as NIXIE_SERVICE_HOST, which nixie refuses as
// settings it doesn't know.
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

// Makes the two folders that nixie shares with the backup job. The kubelet makes a missing subPath as
// root, which nixie's user can't write to.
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
