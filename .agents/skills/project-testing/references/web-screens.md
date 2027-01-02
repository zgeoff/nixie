# Tests of the web client's screens

- Render a screen with [`render`](../../../../apps/web/src/system/test-utils/render.tsx), which
  gives it what a signed-in page has, except the router. Answer its calls with
  [`buildStubNixie`](../../../../apps/web/src/system/test-utils/build-stub-nixie.ts), which runs the
  real client and records each call, so you can check what the screen sent.
- Write a `*.browser.test.ts` file only for what the unit tests' DOM can't show, such as layout.
- When you add a preload to the root `bunfig.toml`, add it to
  [`apps/web/bunfig.toml`](../../../../apps/web/bunfig.toml) and
  [`libs/design-system/bunfig.toml`](../../../../libs/design-system/bunfig.toml) too. rig runs each
  of these packages' unit tests on the list in its own file, which adds a browser DOM.
