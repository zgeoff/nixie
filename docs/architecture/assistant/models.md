# Model choices and spending

The user can choose different models for conversation, background work and small requests. The
choice determines where the assistant sends its words. The bill depends on which provider actually
took each request and how much work it reported, even when the assistant never got a usable reply.

```mermaid
flowchart LR
    Role[Role or task model name] --> Choice[Model choice]
    Choice --> Connection[Provider connection]
    Connection --> Request[Model request]
    Request -->|Usage| Price[Price for that provider and model]
    Price --> Spending[Spending]
    Tool[Paid tool] --> Spending
```

The [model guide](../../guides/models.md) covers connections and prices. The [agent](agent.md) makes
requests during a turn. A feature can also [ask a question](asks-and-reads.md) outside a turn.

## What an empty choice means

In an ordinary thread, nixie uses the model chosen for the agent there. If nobody chose a model for
the thread, nixie uses the agent's preferred model. If the agent has no preference, nixie uses the
conversation model.

A task without a named model uses the default for tasks. If the user left that choice empty, it uses
the conversation model. A named model that disappears has a different meaning. The task waits, even
in the middle of a turn. Falling back could send the task's words somewhere the user never chose for
it.

Leaving the small model empty turns off small requests. A feature can still ask a question using
another role. For example, nixie asks the conversation model to summarise a voice call, so turning
off the activity line's model does not turn off call summaries.

A turn normally keeps the provider and model it began with. If it has to wait for a usable
connection, it can pick up a new choice. The [transcript](conversation.md) can then change even
though the user is still waiting for the same answer.

## What counts as spending

nixie records what a request cost when it records how the request ended. Saving the two together
keeps a restart from counting the same reply twice. A request the provider refused for free counts
as zero. A request cut short by a restart can lack usage, and a model can lack a price. nixie counts
those unknown charges separately so the user can tell when the dollar total is incomplete.

A plan can cover a request that has a list price. The user can compare the work on two models at
those prices even when the provider bills a fixed fee. nixie keeps the price apart from the user's
words, so forgetting a conversation leaves the totals intact.

## Charges for tools

nixie recognises a second report of the same tool charge, so a retry can't add it to the total
twice. If the service definitely billed nothing, the tool can take the charge back. nixie corrects
the periods that included the original charge, even when the answer comes the next day.

The totals use the user's [time zone](times.md). A second currency changes how a page shows the
dollar totals. If the daily exchange rate is unavailable, the page can keep using the last rate
without changing the charges.
