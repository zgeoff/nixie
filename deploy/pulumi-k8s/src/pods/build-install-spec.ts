import type { types } from '@pulumi/kubernetes';
import type { Input } from '@pulumi/pulumi';
import { DATA_PATH, ROOT_KEY_FILE, SECRETS_PATH } from '../constants.ts';
import { buildLockedDownContext, buildPodBase } from './build-pod-base.ts';

export interface InstallSpecInputs {
  readonly image: Input<string>;
  readonly secret: Input<string>;
  readonly claim: Input<string>;
}

// Makes the store on an empty claim. It mounts the root key alone, because an install reads no other
// secret.
export function buildInstallSpec(inputs: InstallSpecInputs): types.input.batch.v1.JobSpec {
  return {
    backoffLimit: 2,
    template: {
      spec: {
        ...buildPodBase(),
        restartPolicy: 'Never',
        containers: [
          {
            name: 'install',
            image: inputs.image,
            args: ['install'],
            volumeMounts: [
              { name: 'data', mountPath: DATA_PATH },
              { name: 'root-key', mountPath: SECRETS_PATH, readOnly: true },
              { name: 'tmp', mountPath: '/tmp' },
            ],
            securityContext: buildLockedDownContext(),
            resources: { requests: { cpu: '100m', memory: '256Mi' }, limits: { memory: '1Gi' } },
          },
        ],
        volumes: [
          { name: 'data', persistentVolumeClaim: { claimName: inputs.claim } },
          {
            name: 'root-key',
            secret: {
              secretName: inputs.secret,
              defaultMode: 0o440,
              items: [{ key: ROOT_KEY_FILE, path: ROOT_KEY_FILE }],
            },
          },
          { name: 'tmp', emptyDir: { medium: 'Memory', sizeLimit: '64Mi' } },
        ],
      },
    },
  };
}
