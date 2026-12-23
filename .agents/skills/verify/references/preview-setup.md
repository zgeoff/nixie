# Attach to a preview

Stop here, and report the preview check as blocked. Attaching needs an SSH sign-in to the preview
machine, which the user refused, so never ask for the two variables in [Set it up](#set-it-up) or
set them. The GitHub tracking issue that
[the agent guidelines](../../../../AGENTS.md#building-from-the-designs) name has the step that
replaces the SSH sign-in.

Push your commits and open the pull request first. The preview builds only the pull request's head
commit.

The preview service comments a link on each pull request. Your first `bun verify attach` opens that
link, and opening it starts a build of the head commit in an imp, a small VM, on the preview
machine. The preview keeps one imp per pull request, so you share its data only with whoever else
opens this pull request's preview. The image runs on an x64 machine only.

## Set it up

`bun verify` reads the way into the preview machine from these two variables.

| Variable                 | Holds                                                                                                              | Example             |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------ | ------------------- |
| `NIXIE_PREVIEW_SSH`      | the SSH destination of the preview machine                                                                         | `ops@imp-host.test` |
| `NIXIE_PREVIEW_IMP_EXEC` | the words that start a command in an imp, without the imp's name; `bun verify` adds the name, `--` and its command | `impctl exec`       |

## Attach

1. Run `bun verify use --target preview`.
2. Run `bun verify attach`. Expect: `ok: true`.
3. When `attach` fails with `error.code` `environment`, read its message:
   - When there is no preview comment yet, or its link is not ready, the preview is building. Run
     `attach` again each minute. After 15 minutes from the first `attach`, tell your caller the
     preview never built.
   - When a variable is missing, report the preview check as blocked.
4. Run `bun verify doctor`. Expect: `data.passed: true`.
5. When `doctor` says the preview serves another commit than `HEAD`, push `HEAD` if you have not,
   and run `bun verify attach --restart`, which opens the link again and so builds `HEAD`. Repeat it
   as step 3 says until it passes, then run `doctor` again. Without `--restart`, `attach` never
   opens the link again while you are attached.
