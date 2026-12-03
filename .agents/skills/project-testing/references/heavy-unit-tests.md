# The heavy unit tests

A unit test file that starts a server, spawns a process, runs Docker or drives a browser carries the
`.heavy` suffix, as `start-stub-model.heavy.test.ts`, and runs in the `heavy` lane under
`test-heavy` in `main.yml`. Every other unit test keeps the plain `.test.ts` name and runs in
`pr.yml`.

- Count a file as heavy when it calls `Bun.serve`, `createServer` or `listen`, spawns a process with
  `Bun.spawn`, `child_process` or Bun's `$`, runs a `docker` command, drives a browser with
  Playwright or `Bun.WebView`, or calls a helper that does one of those. The helper's name is its
  file's name in camel case, so `start-stub-model.ts` gives `startStubModel`.
- Name a new helper that starts a server, spawns a process, runs Docker or drives a browser in a
  file of a `test-utils/` or `mocks/` folder, so the files that call it count as heavy.
- Keep `create-device-procedures`, `create-images-procedures`, `collect-module-record-topic-maps`
  and `run-server-reset` on the plain name, because they caught real failures. Keep them only while
  the PR job fits 5 minutes.
- When you change a file to start a server, rename it with `git mv`. The test in
  [`check-ci-files.test.ts`](../../../../scripts/ci-files/check-ci-files.test.ts) fails until you
  do. Rename the file back when it no longer does.
