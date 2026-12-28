# Run the imp isolation tests

Run the `*.imp.test.ts` suites when you change the imp runtime in `adapters/sandbox-imp/`, or the
sandboxes service it runs. The suites create real imps on an impd, and check what a guest can reach,
what survives a sleep, and when the runtime releases a sandbox. The runtime suite sets its own
limits and network policies. It doesn't check which settings each feature uses.

To run every suite on a branch, push the branch and start the `test-imp` job of
[`main.yml`](../../.github/workflows/main.yml). The job installs an impd on its own runner, so you
need none of the setup below:

```bash
gh workflow run main.yml --ref <branch> -f tests=test-imp
```

Expect: the `test-imp` job passes, and its log lists every suite in the table below, with no failed
or skipped test. CI also runs the job every day on the default branch.

To run one suite from your machine, such as while you debug a failure, use an impd of your own as
the sections below say.

| Suite                                                                                                            | What it checks                                                                         |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| [`build-imp-port.imp.test.ts`](../../adapters/sandbox-imp/src/port/build-imp-port.imp.test.ts)                   | impd preserves files, network isolation and a reverse forward across sleep and wake    |
| [`start-imp-runtime.imp.test.ts`](../../adapters/sandbox-imp/src/runtime/start-imp-runtime.imp.test.ts)          | answers, isolation, disposal after use and reuse of persistent sandboxes               |
| [`start-sandboxes-host.imp.test.ts`](../../apps/nixie/src/sandboxes/test-utils/start-sandboxes-host.imp.test.ts) | a nixie killed at each of six points of an image change leaves one imp, with its files |

## Set up the impd

You need an impd that enforces egress policies, and a token that may create, sleep, wake and destroy
imps.

1. Pick an image that holds `sh` and `curl`, and whose filesystem fits in 4 GiB.
2. Add the image under two names so a test can change a sandbox's image.

   ```bash
   impz images add <image_ref> --name <image_name>
   impz images add <image_ref> --name <next_image_name>
   ```

   Run `impz images list` and check for both names.

## Set the variables

The lane refuses to start while any of these is unset;
[its prepare script](../../scripts/test-utils/prepare-imp-lane.ts) checks them.

| Variable                        | Holds                                                                    |
| ------------------------------- | ------------------------------------------------------------------------ |
| `NIXIE_IMP_TEST_URL`            | the impd's URL                                                           |
| `NIXIE_IMP_TEST_TOKEN`          | the impd token, read from 1Password into the command that runs the tests |
| `NIXIE_IMP_TEST_IMAGE`          | the first image name                                                     |
| `NIXIE_IMP_TEST_NEXT_IMAGE`     | the second image name                                                    |
| `NIXIE_IMP_TEST_HOST_ADDRESSES` | this machine's addresses that an imp could route to, separated by commas |

A public sandbox must reach none of the host addresses, and none of the impd's own addresses, so
list every address of this machine that the impd's network can see.

## Run a suite

Run one suite at a time, from the repo root. Replace `<item>` and `<field>` with the 1Password item
and field that hold your impd's token. The command takes its settings from
[`bunfig.imp.toml`](../../bunfig.imp.toml), which leaves out the root preload that refuses requests
to outside hosts, and its limits from [`rig.config.ts`](../../rig.config.ts):

```bash
NIXIE_IMP_TEST_TOKEN="$(op read 'op://nixie/<item>/<field>')" bun run test:imp <suite>
```

Expect: every test passes. Each test destroys the imps it made, even when it fails.

impd sleeps an idle imp after about a minute, which is longer than the 60 s limit that
`rig.config.ts` sets for one imp test. The suites sleep an imp behind the runtime's back to stand in
for that. To check impd's own idle sleep, leave an imp with an open reverse forward idle for longer
than its idle timeout, and check that the forward answers again after the runtime opens the sandbox.

When you change the imp runtime or the sandboxes service, also check these by hand:

1. Keep a sandbox busy while its model stays quiet. nixie's 10-second check must not cut it, because
   a cut request is sent again and paid for twice.
2. Time how long a sleep and a wake take. A sleep must end within nixie's 5-second stop limit.
3. Start nixie with the sandbox host down, send a message, then start the host. The message must be
   answered.

## Clean up

An interrupted test can leave imps behind. List them first. Remove only imps you know belong to that
test. A name starting with `nixie-sbx-` or `nixie-test-` alone doesn't identify the test. A running
nixie uses `nixie-sbx-` too.

```bash
impz list
impz remove <imp_name>
```
