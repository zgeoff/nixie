# Questions outside a turn

While the assistant works, the user can see a short line describing what it is doing. To write that
line, nixie can read the tools the assistant has called and ask a model to describe the work. The
model gets one question, no tools and no turn of its own. A failure to write the line leaves the
assistant free to carry on.

```mermaid
flowchart LR
    Turn[Assistant turn] -->|Tool calls| Log[Event log]
    Log -->|Relevant work| Question[One question]
    Question --> Model
    Model -->|Complete answer| Check[Check for secrets]
    Check -->|Safe to show| Line[Activity line]
    Model -->|Usage| Spending
```

During a [turn](agent.md), the assistant can use several replies to decide what to do next. For a
single question, nixie checks the [permission for that job](models.md#who-chooses-the-use). The
activity line uses the small model. A summary of a [voice call](../connections/calls.md) uses the
conversation model. Without the corresponding permission, nixie sends no question. The user's
[rules](../policy/rules.md) still govern where the question can go.

## What survives a summary

The model works from a [transcript](conversation.md) that can start over. The
[event log](../platform/event-log.md) can still hold the earlier calls. The assistant can search
results from its own thread across that boundary. It can't choose another thread to search.

Permission to see an old result doesn't reopen everything the result referred to. For example, a
short reference to a [web page](../connections/web-pages.md) works only in the transcript that
created it. The transcript can still hold the tool call and its result after the user
[forgets the action](../../decisions/0072-forget-is-narrow.md).

## What the model can still answer

nixie records when a separate question began and ended. It leaves the words of the question out of
that record and keeps no [request copy](request-copies.md). If the user forgets a message the model
already received, the model can still finish its answer. The answer can repeat words from the
message.

## When there's no answer

nixie removes secrets it recognises before shortening text for a question. Cutting first could leave
half a secret that the check would miss. A blank or incomplete reply, or one in which nixie detects
a secret, never reaches the caller. nixie doesn't retry the question.

The provider can still charge for a discarded reply. nixie records the usage the provider reports,
even if the activity line stays blank. A restart ends outstanding questions, so the provider may
have done work that nixie can't price.
