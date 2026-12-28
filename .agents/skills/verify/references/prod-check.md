# The prod check

After a release starts, check the user's nixie through the `prod` target of `bun verify`. Hand back
each doctor check's result and each read's result.

`prod` holds a real person's data, so you only read it:

- Run only the commands on this page. `bun verify` refuses each other command that changes data on
  `prod`, with exit 3 and `error.code` `read-only`. Leave a refused command undone, and report it.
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
| `NIXIE_PROD_URL`        | the web origin of that nixie                            | `prod conversation`, `prod tasks`              |
| `NIXIE_PROD_TOKEN`      | a token from the file that nixie's reader setting names | `prod conversation`, `prod tasks`              |
| `NIXIE_PROD_VERSION`    | the version you check, such as `2.4.0`, with no `v`     | `doctor`, which accepts any version without it |

1. Write the kubeconfig to your scratch folder, outside the repo. Its account needs `get` on `pods`,
   `pods/log`, `statefulsets` and `services/proxy` in nixie's namespace, and nothing else.
2. Set the token from the command that reads it, so it is never printed. With no URL or no token,
   run only the doctor, `prod health` and `prod mail`, and report `prod conversation` and
   `prod tasks` as not run.

## Run it

1. Run `bun verify use --target prod`.
2. Run `bun verify attach`. Expect: `ok: true`.
3. Run `bun verify doctor`. Expect: `data.passed: true`. When a check fails, follow
   [When the doctor fails](#when-the-doctor-fails), and come back here once `doctor` passes.
4. Run `bun verify prod health`. Expect: `data.status` is `ready`.
5. Run `bun verify prod conversation`. Expect: a `data.messageCount` from 0 to 5, because it reads
   only the newest 5 messages.
6. Run `bun verify prod tasks`. Expect: a `data.taskCount`, of any size.
7. When the release touches mail, follow the [mail map](feature-mail.md), including the 60-second
   wait. A pass shows the last known status was `running` and no read failure was logged since
   `--since`. It cannot confirm a successful poll or delivery during the wait.
8. Run `bun verify detach`, and remove the kubeconfig file. Do this step after a failure too.

## When the doctor fails

Read the failed check's `message` in `data.results`:

- `prod-version`: the pod runs another version, is unready or has a rollout in progress. Even when
  the image stays the same, the controller must observe the latest StatefulSet generation. The
  StatefulSet's current revision and the pod's `controller-revision-hash` label must both match the
  update revision. Run `doctor` again each minute. After 10 minutes, report the message and go to
  step 8.
- `prod-health`: nixie is `degraded` or `unready`. Report the status and each part that is down in
  the message, and go to step 8.
- `prod-errors`: nixie logged an error line since its container started, up to an hour back. Report
  each event name in the message, and go to step 8.

**Reply:** Give each doctor check's result, the status and the two counts from the reads. For
`prod mail`, give the last logged health and the failure count when available. Report each failed or
refused command with its `error.code` or the check's message.
