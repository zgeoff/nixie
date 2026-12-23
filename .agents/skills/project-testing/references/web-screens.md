# Tests of the web client's screens

- Render a screen with [`render`](../../../../apps/web/src/system/test-utils/render.tsx), which
  gives it what a signed-in page has, except the router. Answer its calls with
  [`buildStubNixie`](../../../../apps/web/src/system/test-utils/build-stub-nixie.ts), which runs the
  real client and records each call, so you can check what the screen sent.
- Put a whole journey in [the e2e lane](./e2e-lane.md). Write a `*.browser.test.ts` file for what
  needs a real browser and is less than a journey, such as layout. Test everything else as a unit
  test, with Testing Library for a screen and without it for plain code.
- When you add a preload to the root `bunfig.toml`, add it to
  [`apps/web/bunfig.toml`](../../../../apps/web/bunfig.toml) too. rig runs the web client's unit
  tests on the list there, which adds a browser DOM.
