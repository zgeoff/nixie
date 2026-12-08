# The userns lane

The shell guest runs each command in new user, network and process namespaces, through `unshare`.
Its `*.userns.test.ts` suites need a Linux host that allows unprivileged user namespaces.

- Check your host with `unshare --user --map-root-user true`. When it fails, run
  `sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0`, the step CI runs before the lane.
- Never add a skip for a host that refuses them. A skipped suite has not passed, and CI's runner
  allows them.
- Put a test in a `*.userns.test.ts` file only when it runs a command through `unshare`. Test the
  rest of the shell guest in its unit tests.
