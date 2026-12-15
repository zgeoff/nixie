# Live activity during a turn

**Draft for owner review** ·
[Show what the assistant is doing](https://linear.app/zgeoff/issue/GEO-3067)

You ask the assistant to find a campsite. While it works, you see one changing line beside the
spinner. It sounds like your assistant.

| What the assistant does                         | What you might see                                |
| ----------------------------------------------- | ------------------------------------------------- |
| Opens a notebook entry about last summer’s trip | _Digging through last summer’s camping notes…_    |
| Searches for campsites with hot showers         | _Hunting for a hot shower in the great outdoors…_ |
| Reads a campground’s pet policy                 | _Checking whether the dog gets to come…_          |

Each line replaces the last. When the work ends, the line disappears. You can still expand the steps
to see what happened.

## How it works

```mermaid
flowchart LR
  details[Recent tool calls and results] --> model[Optional model]
  persona[Assistant persona] --> model
  model --> line[One shared status line]
  details --> steps[Expandable steps]
```

Choose a [model profile](../../guides/loop-harness.md) you trust with the assistant’s persona and
recent activity. Even after redaction, its provider can see personal details. Here, `brief` is an
existing profile. Omit `activity` to keep the spinner alone.

```yaml
models:
  roles:
    conversation: main
    activity: brief
```

Give the model the persona and a small sample of the
[activity details](../../architecture/channels/web-client.md#conversation-and-activity) you can see.
Search terms, page titles and other clues in tool arguments and results help it follow the work even
when the assistant takes a detour.

The assistant never waits for the line or supplies notes. Its prompts and tools stay unchanged. The
web client gets the line over the live feed. Keep it out of chat history and the assistant’s
context.

## Writing the line

> Describe what’s happening now in one short phrase. Use the assistant’s voice without speaking in
> the first person. A little personality is welcome. Plain is fine. Don’t give instructions, ask for
> permission or claim a result. If there’s nothing useful to say, stay quiet.

## When to update

- Ask for a line after six seconds of work if there’s tool activity. Refresh only on new activity,
  at most once every 15 seconds. These timings are starting values.
- Share one temporary line across visible tabs on the same conversation or task. Stop asking when
  the last viewer leaves.
- Use up to four recent calls and their results from this turn. Scrub known secrets from inputs and
  output. Send at most 4 KiB of activity text. Never fetch extra details.
- Make one tool-free [model request](../../architecture/core/loop-guest.md) per update. Keep it
  separate from the assistant’s session. Apply
  [deployment spending limits](../../architecture/policy/spending.md) outside the task’s allowance.
  A shared provider allowance can run out sooner.

## When to stay quiet

Show the spinner alone if the model is slow, unavailable or silent. Clear the line when an approval
needs attention, work stops, you forget the source or you lose access. Drop late replies.

The model can guess wrong. You can check the original steps. The status line never asks you to
approve anything.

## Builder decides

Choose how to clip the activity, schedule updates and discard stale replies.
