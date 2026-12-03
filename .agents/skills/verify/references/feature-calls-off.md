# calls-off

Contents: [Journey](#journey), [End state](#end-state).

A nixie whose config has no `voice` section has no calls. It starts no calls part and leaves `voice`
out of the features that `nixie.read` reports. A journey cannot read the tool that ends a call,
because it sits only in the tool registry. The calls-off e2e suite checks that the tool is absent.
The web client hides the Call entry of its menu, and a direct visit to `/call` shows a page that
reads "This feature is off in this nixie".

Run this journey on a plain `up`, with `NIXIE_VERIFY_CALLS` unset in the shell, because a test build
turns calls on only when that variable is 1. On `preview`, skip this journey and list the feature as
not verified there in your reply, because the preview's config holds a `voice` section only when its
deployment sets one.

Before you start, run `env -u NIXIE_VERIFY_CALLS bun verify up --restart` and `bun verify doctor`.

## Journey

1. Sign the browser in, record under this feature, and open the conversation page. The menu has no
   link named "Call".

   ```bash
   bun verify use --feature calls-off
   bun verify sign-in
   bun verify browser goto /
   bun verify browser snapshot --until-text 'Send' --until-no-text 'link "Call"'
   ```

2. Visit the call page by its address. It says the feature is off, and has no button to start a
   call.

   ```bash
   bun verify browser goto /call
   bun verify browser snapshot --until-text 'This feature is off in this nixie' --until-no-text 'button "Start a call"'
   ```

## End state

- In step 1, the menu held no Call entry.
- In step 2, the call page said that the feature is off in this nixie.
