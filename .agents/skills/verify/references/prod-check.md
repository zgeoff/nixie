# The prod check

After a release starts, check the user's nixie through the `prod` target of `bun verify`.

Keep production data read-only.

- Run only the commands below and those in the linked mailbox check for a mail release. If
  `bun verify` refuses a write, report exit 3 and `error.code` `read-only`.
- Publish no report of this check. Hand back the items in the **Reply** line instead.
- Never send nixie a message, by any route. A message becomes a turn of a real conversation.

The doctor's checks need nixie on Kubernetes, as the StatefulSet `nixie` in the namespace `nixie`.
For a nixie that runs elsewhere, skip `doctor`, `prod health` and `prod mail` in the steps below,
and ask your caller for what `nixie health` prints on its host.

## Set it up

Pass these variables to every `bun verify` command, such as by an `export` in the same shell call.
Ask your caller where the deployment keeps each one.

| Variable                | Holds                                                   | Needed by                                      |
| ----------------------- | ------------------------------------------------------- | ---------------------------------------------- |
| `NIXIE_PROD_KUBECONFIG` | the path of a kubeconfig that can only read             | `doctor`, `prod health`, `prod mail`           |
| `NIXIE_PROD_URL`        | the web origin of that nixie                            | `prod threads`                                 |
| `NIXIE_PROD_TOKEN`      | a token from the file that nixie's reader setting names | `prod threads`                                 |
| `NIXIE_PROD_VERSION`    | the version you check, such as `2.4.0`, with no `v`     | `doctor`, which accepts any version without it |

1. Write the kubeconfig to your scratch folder, outside the repo. Its account needs `get` on `pods`,
   `pods/log`, `statefulsets` and `services/proxy` in nixie's namespace, and nothing else.
2. Set the token from the command that reads it, so it is never printed. If you lack the URL or
   token, skip `prod threads` and report what was missing.

## Run it

1. Run `bun verify use --target prod`.
2. Run `bun verify attach`. Expect: `ok: true`.
3. Run `bun verify doctor`. Expect: `data.passed: true`. When a check fails, follow
   [When the doctor fails](#when-the-doctor-fails), and come back here once `doctor` passes.
4. Run `bun verify prod health` and check that `data.status` is `ready`.
5. Run `bun verify prod threads`. Expect: `ok: true`, with the number of its latest threads in
   `data.threadCount`.
6. When the release touches mail, follow the
   [deployed mailbox check](feature-mail.md#the-mailbox-of-a-deployed-nixie).
7. Run `bun verify detach`, and remove the kubeconfig file. Do this step after a failure too.

## When the doctor fails

Read the failed check's `message` in `data.results`:

- `prod-version`: the pod runs another version, is unready or has a rollout in progress. Even when
  the image stays the same, the controller must observe the latest StatefulSet generation. The
  StatefulSet's current revision and the pod's `controller-revision-hash` label must both match the
  update revision. Run `doctor` again each minute. After 10 minutes, report the message and go to
  step 7.
- `prod-health`: nixie is `degraded` or `unready`. Report the status and each part that is down in
  the message, and go to step 7.
- `prod-errors`: nixie logged an error line since its container started, up to an hour back. Report
  each event name in the message, and go to step 7.

**Reply:** Give each doctor check's result, the status and the thread count. For `prod mail`, give
the last logged health and the failure count when available. Report each failed or refused command
with its `error.code` or the check's message.
