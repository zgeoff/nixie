# The heavy unit tests

Give a unit test file that starts a server, spawns a process, runs Docker or drives a browser the
`.heavy` suffix, as in `start-stub-model.heavy.test.ts`. It then runs in the `heavy` lane under
`test-heavy` in `main.yml`, which keeps the pull request's unit job within 5 minutes. Keep the plain
`.test.ts` name on every other unit test, and on the exceptions below, so it runs in `pr.yml`.

- Count a file as heavy when it calls `Bun.serve`, `createServer` or `listen`, spawns a process with
  `Bun.spawn`, `child_process` or Bun's `$`, runs a `docker` command, drives a browser with
  Playwright or `Bun.WebView`, or calls a helper that does one of those. The check finds a helper by
  its file's name in camel case, so `start-stub-model.ts` gives `startStubModel`.
- Put a new helper that does one of those in the package's `src/test-utils/` or a `mocks/` folder.
  The check follows helpers only there, so it misses a test that starts something through a helper
  in `libs/testing/src/` or through a product module. Give such a test the `.heavy` suffix yourself.
- Keep `create-device-procedures`, `create-images-procedures`, `collect-module-record-topic-maps`
  and `run-server-reset` on the plain name, because they caught real failures in pull requests. Move
  them to `.heavy` when the pull request's unit job no longer fits 5 minutes.
- When you change a file so that it does one of those, rename it with `git mv`, because the test in
  [`check-ci-files.heavy.test.ts`](../../../../scripts/ci-files/check-ci-files.heavy.test.ts) fails
  until you do. When a change leaves the file doing none of them, rename it back to `.test.ts`.
