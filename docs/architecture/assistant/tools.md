# Which tools the model can use

The model can know a tool's name without having its instructions or permission to use it. For
example, the assistant might have a tool for writing mail but still need the user's approval to send
a particular message. nixie decides which tools to offer for the work, which instructions the model
needs and whether the requested action can go ahead.

```mermaid
flowchart TD
    Reach[Access for this work] --> Offered[Offered tools]
    Offered -->|At opening| Loaded[Loaded tools]
    Offered -->|Search in a thread| Loaded
    Offered -->|Search on a voice call| ByName[Call a tool by name]
    Loaded --> Call[Tool call]
    ByName --> Call
    Call -->|Missing instructions| Skill[Skill text]
    Skill --> Model[Model]
    Call -->|Instructions seen| Action[Action]
    Action -->|Result| Model
```

A [feature](../server/features.md) describes the operation behind each tool it supplies. The
[agent](agent.md) keeps track of what the model saw. The user's [rules](../policy/rules.md) apply
even if the model has already used the tool in this turn.

## Which work can use a tool

nixie starts from a shared catalogue for ordinary threads and voice calls. Each agent can use the
tools its profile gives it access to. A profile with no list of tools gives access to every tool,
including those nixie gains later. Some tools are specific to the work, such as saying goodbye on a
call. The user answers approval cards and manages passkeys. The assistant can ask the user to do
something in the browser, such as answering a ring or choosing a file to upload.

## How a tool reaches the model

In a thread, when a model can load more tools, it starts with a selection and a search tool. A
search can bring another definition into later requests. If the model guesses the name of a tool
that nixie knows it hasn't shown yet, the call stops. The model has to search and try again. A model
that cannot load more tools gets the offered list up front.

On a [voice call](../connections/calls.md), the model starts with a selection and uses `tool_search`
to find more tools. The speech service keeps its list fixed for the session, so the model uses
`tool_call` to run a tool it finds. The same rules apply to tools from the starting selection and
from search.

## When a skill covers a call

The user can edit the persona and individual prompts as separate
[versioned items](../platform/settings-and-versions.md). A skill can put instructions closer to the
work by naming the tools it covers. Each agent can use the enabled skills its profile gives it
access to. nixie presents skill text to the model as instructions. The user and the assistant share
one history for each skill they write.

Seeing a skill's description in the catalogue does not count as reading its instructions. If the
model tries a covered tool without them, nixie answers with the instructions and stops that attempt.
The model can reconsider the call. Reading the instructions directly counts too.

An earlier version of the same written skill satisfies the check. For a skill that comes with nixie,
the model must read the instructions again when their content changes.

## When an outside tool changes

A [tool server](../../guides/tool-servers.md) can change a tool between a request and the user's
approval. nixie compares listings by content, so a server that returns the same tools in a different
order does not prompt a change notice. If the list changes, the assistant can learn about it the
next time it works on an affected thread. The change alone needn't wake the thread.

At [send](../policy/sends.md) time, nixie checks the tool again. A missing tool, a move to another
address or arguments that no longer fit can stop the call. When the tool changed at the same address
and the arguments still fit, nixie can ask the user about the changed tool. The user approved only
the call they saw.
