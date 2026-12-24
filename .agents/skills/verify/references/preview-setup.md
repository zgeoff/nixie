# Attach to a preview

Push your commits and open the pull request first. The preview builds only the pull request's head
commit.

The preview service comments a link on each pull request, and that link is all you need. Your first
`bun verify attach` opens it, which starts a build of the head commit on the preview machine. The
preview signs in every browser that opens it. You share its data with whoever else opens this pull
request's preview.

## Attach

1. Run `bun verify use --target preview`.
2. Run `bun verify attach`. Expect: `ok: true`.
3. When `attach` fails with `error.code` `environment`, the preview is building, or has no comment
   yet. Run `attach` again each minute. After 15 minutes from the first `attach`, tell your caller
   the preview never built.
4. Run `bun verify doctor`. Expect: `data.passed: true`.
5. When `doctor` says the preview serves another commit than `HEAD`, push `HEAD` if you have not,
   and run `bun verify attach --restart`, which opens the link again and so builds `HEAD`. Repeat it
   each minute until it passes, for up to 15 minutes as in step 3, then run `doctor` again. Without
   `--restart`, `attach` never opens the link again while you are attached.

## What you can check there

- Judge the page alone. The link is the only way in, so you can run no command on the preview's
  machine and read no row of its database.
- Expect `bun verify publish` to post your verdicts and the list of commands, and to count files in
  `data.local`. It keeps the evidence on your machine, because the evidence holds the preview's
  private address and the pull request is public.
- Leave the preview's address out of the text you give `done`, because `publish` posts that text.
- Check the enrol form on `local`, because each page you open on a preview signs you in.
