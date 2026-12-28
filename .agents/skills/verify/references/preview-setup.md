# Attach to a preview

Push your commits and open the pull request first. The preview builds only the pull request's head
commit.

The preview service comments a link on each pull request, and that link is all you need. Your first
`bun verify attach` opens it, which starts a build of the head commit. The preview signs in every
browser that opens it. You share its data with whoever else opens this pull request's preview.

## Attach

1. Run `bun verify use --target preview`.
2. Run `bun verify attach`. Expect: `ok: true`.
3. When `attach` fails with `error.code` `environment`, read its message.
   - While the preview is building, or the pull request has no preview link yet, run `attach` again
     each minute. After 15 minutes from the first `attach`, tell your caller the preview never
     built.
   - When the preview did not start, open the preview link and read the reason on its page.
     - When the host had no room to wake the preview, run `attach` again each minute, for up to 15
       minutes, then tell your caller.
     - When the deploy failed, push a fix, or press the page's retry button, because opening the
       link again does not retry the build.
   - When the preview has ended, tell your caller.
4. Run `bun verify doctor`. Expect: `data.passed: true`.
5. When `doctor` says the preview serves another commit than `HEAD`, push `HEAD` if you have not,
   and run `bun verify attach --restart`, which opens the link again and so builds `HEAD`. Repeat it
   each minute until it passes, for up to 15 minutes as in step 3, then run `doctor` again. Without
   `--restart`, `attach` never opens the link again while you are attached.

## Check a feature there

Before you reset the preview, check which services you need for the map.

- To follow a map that queues replies, run `action reset-data --model scripted`, then `sign-in`. The
  preview starts with the real model, and refuses `action script-reply` until then.
- Expect a persona on the real model, because each new preview writes one that tells the assistant
  to go along with tests. To see nixie with no persona, use the scripted model.
- Run `action reset-data` only when nobody else is using the preview, because it deletes everything
  they made there. Run it again with no `--model` when you finish, so the next person finds the real
  model.
- A scripted reset on `preview` leaves the real web service in place. Skip searches and fetches
  there because they can send live requests. Use `local` with the scripted model for the stand-ins
  in the [web map](feature-web.md), [recordings map](feature-recordings.md) and
  [texts map](feature-texts.md).
- The gateway refuses real model requests once spending reaches $2 for the UTC day or $2 for the UTC
  month. It records charges after replies, so requests already in progress can take spending over
  either limit. A new preview starts at zero. To keep checking, switch to scripted replies.
- On the real model, wait for a turn to end with
  `browser snapshot --wait-ms 60000 --until-no-text 'button "Interrupt"'`. When no reply stands
  under your message yet, run the command again. Judge the reply by reading it.
- Use `local` to check an edit you have not pushed, the enrol form, how nixie recovers from a kill,
  and a program that the model runs.
- Expect `bun verify publish` to post your verdicts and the list of commands, and to count files in
  `data.local`. It keeps the evidence on your machine, because the evidence holds the preview's
  private address and the pull request is public.
- Leave the preview's address out of the text you give `done`, because `publish` posts that text.
