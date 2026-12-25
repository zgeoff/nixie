# Attach to a preview

Push your commits and open the pull request first. The preview builds only the pull request's head
commit.

The preview service makes one preview for each open pull request. `bun verify attach` finds it
through the service's API and opens it, which starts a build of the head commit or wakes the
preview. You share its data with whoever else uses this pull request's preview.

## Set it up

Set `STICKYBEAK_URL` and `STICKYBEAK_TOKEN` for every `bun verify` command. A sandboxed session that
is set up for previews already holds both, so check first with
`test -n "$STICKYBEAK_URL" && test -n "$STICKYBEAK_TOKEN"`.

Otherwise ask your caller for the address, and for the command that reads the token from their
password manager. Export both in the same shell call as your `bun verify` commands, with that
command inside the token's assignment, so the token is never printed, written to a file or pasted
into the chat:

```bash
export STICKYBEAK_URL=<address>
export STICKYBEAK_TOKEN="$(<command>)"
bun verify use --target preview
```

Without both variables, report the preview check as blocked.

| Variable           | Holds                              | Example                         |
| ------------------ | ---------------------------------- | ------------------------------- |
| `STICKYBEAK_URL`   | the preview service's address      | `https://previews.example.test` |
| `STICKYBEAK_TOKEN` | your token for the preview service | `<token>`                       |

## Attach

1. Run `bun verify use --target preview`.
2. Run `bun verify attach`. Expect: `ok: true`.
3. When `attach` fails with `error.code` `environment`, read its message.
   - While the pull request has no preview yet, or the preview is not ready, run `attach` again each
     minute. After 15 minutes from the first `attach`, tell your caller the preview never built.
   - When the message says that the deploy failed, or that the try before failed, read the reason.
     Push a fix when your commit caused it. Otherwise run `attach` again, because opening the
     preview retries the deploy.
   - When the preview did not wake, or the machine host has no room to wake it, run `attach` again
     each minute, for up to 15 minutes, then tell your caller.
   - When a variable is missing, the service refuses your token or the service did not answer, check
     [Set it up](#set-it-up), then tell your caller.
   - When the preview has ended, tell your caller.
4. Run `bun verify doctor`. Expect: `data.passed: true`.
5. When `doctor` says the preview serves another commit than `HEAD`, push `HEAD` if you have not,
   and run `bun verify attach --restart`, which opens the preview again and so deploys `HEAD`.
   Repeat it each minute until it passes, for up to 15 minutes, then run `doctor` again. A plain
   `attach` keeps the live run.

## The model's spend

You can spend $2 on the real model in each preview, counted for the day and for the month in UTC.
Deploying a pushed commit empties the preview's data and starts a new $2.

Once the $2 is spent, a turn fails with no reply, and you see in the conversation that the model
provider's quota is reached. You meet the same limit when you press "Retry", and `action reset-data`
keeps the spend. To go on, push a commit and run `bun verify attach --restart`.

## Empty the data

Run `bun verify action reset-data` after `doctor` passes, when a feature file says to start with no
messages. It keeps the browser's sign-in. Run it only when nobody else is using the preview, because
it deletes everything they made there.

## Publish the report

Expect `bun verify publish` to post your verdicts and the list of commands, and to count files in
`data.local`. It keeps the evidence on your machine, because the evidence holds the preview's
private address and the pull request is public. Leave that address out of the text you give `done`,
because `publish` posts that text.
