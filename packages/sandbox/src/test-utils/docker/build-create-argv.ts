import type { SandboxSpec } from '../../types.ts';

export const OWNER_LABEL = 'nixie.sandbox.owner';

// The uid and gid of every guest process: nobody, which owns nothing in the image.
const GUEST_USER = '65534:65534';
const PIDS_LIMIT = 256;

// A sandbox is a container with no network, a read-only root, no capability, no setuid gain, limits
// on memory, processes and CPU, and a tmpfs at /tmp as its disk. Its own process only keeps it up,
// and every guest command runs as an exec.
export function buildCreateArgv(name: string, spec: SandboxSpec): readonly string[] {
  const memory = `${String(spec.limits.memoryMiB)}m`;

  return [
    'create',
    '--name',
    name,
    '--label',
    `${OWNER_LABEL}=${spec.owner}`,
    '--network',
    'none',
    '--read-only',
    '--tmpfs',
    `/tmp:rw,nosuid,nodev,size=${String(spec.limits.diskMiB)}m,mode=1777`,
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--pids-limit',
    String(PIDS_LIMIT),
    '--memory',
    memory,
    '--memory-swap',
    memory,
    '--cpus',
    String(spec.limits.vcpus),
    '--user',
    GUEST_USER,
    '--workdir',
    '/tmp',
    '--init',
    '--entrypoint',
    'sleep',
    spec.image,
    'infinity',
  ];
}
