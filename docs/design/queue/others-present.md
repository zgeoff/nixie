# I have company

- **Status:** Draft for owner review
- **Work item:**
  [Share a change of surroundings](https://linear.app/zgeoff/issue/GEO-3059/tell-the-companion-when-others-are-present)

Let your companion know when other people are around.

## Shape

```mermaid
flowchart LR
  client[Signed-in client] --> change[Set current context]
  change --> state[Latest value]
  change --> event[Wake the main conversation once]
  state --> clients[Other signed-in clients]
  state --> opening[Conversation opening]
```

## Contracts

Show one toggle labelled **I have company** in the signed-in client's main controls. Use the
companion's configured name in the hint, as in “Let Robin know when other people are around.”

```ts
await surroundings.read(); // → { hasCompany: false, version: 3 }
await surroundings.set({ hasCompany: true, version: 3 });
// → { hasCompany: true, version: 4 }
```

- Start with the toggle off. Only you can change it. Share the setting across your clients.
- Commit the value and the event together. Repeating the current value succeeds silently. On a
  conflicting stale edit, show the latest choice before you try again. A lock or connection cover
  hides the setting and any pending change. When the client reopens, show the last confirmed value
  and ask for a new tap if the change never reached nixie. Never apply a pending offline edit
  automatically.
- When you turn it on, tell the companion “Avery has company.” When you turn it off, say “Avery
  turned off ‘I have company’.” Use your configured name in both notices. After a restart or
  compaction, render the current choice once with the conversation status. When opening a session,
  acknowledge pending changes through the version in that status without inserting a second notice.
  Multiple pending changes at session opening collapse into that single current value. During an
  active turn, deliver changes at the next ordinary inbox read. Never replay an older value as the
  current one.
- Keep the wording brief. Leave tone and judgement to the companion. A change requires no spoken or
  written acknowledgement.

## Constraints

- Preserve the choice across restarts and reconnects. When changes happen close together, keep their
  order and display the latest confirmed value on every client.
- Leave permissions, layouts, notification settings and [client locking](client-lock.md) unchanged.
  Keep the control independent of the camera, microphone and device presence.
- Devices need not identify or count the people in the room. Keep the record to the choice, version
  and ordinary event metadata.
- Verify that two clients converge, that a retry creates no second notice and that a fresh
  conversation session sees the current setting without a new wake.

## Decisions

- Share the setting explicitly. The companion decides how to adapt, as in any conversation.

## Designer's calls and assumptions

- **Wake the main conversation on a change.** A change may matter before a scheduled update is shown
  or spoken. Let the companion finish silently. Review the wake in the
  [work item](https://linear.app/zgeoff/issue/GEO-3059/tell-the-companion-when-others-are-present).
- **Keep the first version in the main conversation.** A separate call thread or background task
  receives no new automatic context.

## Builder decides

Choose the control's placement, the version representation and the existing live topic to refresh.

## Out of scope

Automatic detection, different personas, per-room settings and mandatory behaviour changes.
