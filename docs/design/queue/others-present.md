# Let the companion know when others are present

- **Status:** Draft for owner review
- **Work item:**
  [Share a change of surroundings](https://linear.app/zgeoff/issue/GEO-3059/tell-the-companion-when-others-are-present)

When friends come over, you can tell the companion that others are present with one tap. Switch back
to **Private** when you have the room to yourself. The companion can take that context into account
in conversation or when choosing what to show. When you choose **Private**, you describe your
surroundings without restricting what a device can display or play. Only the main conversation gets
the notice.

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

Offer **Private** and **Others present** in the signed-in client's main controls. Show the current
choice in text so you can check it at a glance.

```ts
await surroundings.read(); // → { value: "private", version: 3 }
await surroundings.set({ value: 'others_present', version: 3 });
// → { value: "others_present", version: 4 }
```

- Store one value across your clients. Start at Private. Only you can set it. Never infer who else
  can access a device from this setting.
- Commit the value and the event together. Repeating the current value succeeds silently. On a
  conflicting stale edit, show the latest choice before you try again. A lock or connection cover
  hides the setting and any pending change. When the client reopens, show the last confirmed value
  and ask for a new tap if the change never reached nixie. Never apply a pending offline edit
  automatically.
- On a change, give the conversation one factual notice, such as “Others are present.” or “The
  setting is now Private.” After a restart or compaction, render the current choice once with the
  conversation status. When opening a session, acknowledge pending changes through the version in
  that status without inserting a second notice. Multiple pending changes at session opening
  collapse into that single current value. During an active turn, deliver changes at the next
  ordinary inbox read. Never replay an older value as the current one.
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
  receives no new automatic context. This control gives the companion information and cannot
  guarantee that a screen or speaker will stay quiet.

## Builder decides

Choose the control's placement, the version representation and the existing live topic to refresh.

## Out of scope

Automatic detection, different personas, per-room settings and mandatory behaviour changes.
