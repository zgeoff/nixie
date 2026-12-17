import type { SandboxSpec } from '@heynixie/sandbox';

export const OWNER_LABEL = 'nixie.sandbox.owner';

// The uid and gid of every guest process: nobody, which owns nothing in the image.
const GUEST_USER = '65534:65534';
const PIDS_LIMIT = 256;

// Execs as root, as in impd's VM, so a guest can own its folders and drop to its own user.
export interface RootProfile {
  // each gets a tmpfs of its own, beside /tmp, such as /work
  readonly writablePaths: readonly string[];
}

// The powers a root guest needs to chown its folders, and to run a program as another user and stop
// it with a signal. Docker grants each by default, and no more of its defaults.
const ROOT_CAPABILITIES = ['CHOWN', 'SETUID', 'SETGID', 'KILL'] as const;

// A sandbox is a container with no network, a read-only root, no capability, no setuid gain, limits
// on memory, processes and CPU, and a tmpfs at /tmp as its disk. Its own process only keeps it up,
// and every guest command runs as an exec.
export function buildCreateArgv(
  name: string,
  spec: SandboxSpec,
  root: RootProfile | null,
): readonly string[] {
  const memory = `${String(spec.limits.memoryMiB)}m`;
  const tmpfs = `rw,nosuid,nodev,size=${String(spec.limits.diskMiB)}m`;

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
    `/tmp:${tmpfs},mode=1777`,
    ...(root?.writablePaths.flatMap((path) => ['--tmpfs', `${path}:${tmpfs}`]) ?? []),
    '--cap-drop',
    'ALL',
    ...(root === null ? [] : ROOT_CAPABILITIES.flatMap((capability) => ['--cap-add', capability])),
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
    root === null ? GUEST_USER : '0:0',
    '--workdir',
    '/tmp',
    '--init',
    '--entrypoint',
    'sleep',
    spec.image,
    'infinity',
  ];
}
