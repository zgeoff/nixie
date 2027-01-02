# Model accounts, choices and spending

The user can connect one account and allow it to receive pictures without allowing it to receive
recordings. The user chooses a model and the account that will run it. Permission covers one use of
that account, so choosing a model or adding one to a catalogue grants no access. Two accounts with
the same provider can serve the same model and have different permissions and bills.

```mermaid
flowchart LR
    Job[Job] --> Use[Required use]
    Job --> Choice[Model choice]
    Choice --> Account[Account]
    Use --> Permission[Permission]
    Account --> Permission
    Permission -->|Allowed| Rules[Rules for the caller]
    Rules -->|Allowed| Request[Request]
    Request -->|Usage| Spending[Spending]
```

The [model guide](../../guides/models.md) covers setup. The [secrets service](../policy/secrets.md)
limits how each request can carry a credential. The [rules](../policy/rules.md) can still refuse the
request, even when the user has allowed the account to do that job.

## Who chooses the use

The distribution fixes the use for each job. For example, the [agent](agent.md) can ask the
conversation model a question during a turn. A [call](../connections/calls.md) can ask that same
model to summarise a transcript only with separate permission. An unrecognised job gets no model.
Neither a model nor a tool argument can change the use to get past a refusal.

The standard distribution shares accounts, catalogues and prices across features. Each feature still
controls what it sends and how it handles an interruption. A live call can reconnect, while a lost
reply to a [drawing request](../connections/pictures.md) can leave a bill and no safe retry. A
smaller distribution can supply its own model without installing account management.

## What an empty choice means

An agent uses the model chosen for it in that thread, then its own preferred model if the thread has
no choice. If neither is set, the agent uses the conversation model. An unavailable named choice
makes the agent wait. Choosing another account automatically could send the user's words to a
different service.

Leaving the small model empty turns off activity lines. Other
[questions outside a turn](asks-and-reads.md) have their own uses. If a question has no permitted
model, the caller can finish without its answer.

## Work in progress

Once a turn sends a request, the agent keeps the account, model and permission for retries across a
restart. A new default affects the next turn. A successful key replacement on the same account
closes outstanding approval cards and lets authorised work use the replacement. A late refusal of
the previous key cannot disable the replacement.

When the user stops a use, nixie cancels requests under that permission. Granting the use again
creates a distinct permission, so old work cannot resume on the strength of a later approval. A
[restored store](../../decisions/0079-a-restored-store-starts-held.md) still starts paused.

## Accounts after an upgrade

[nixie keeps earlier accounts separate](../../decisions/0088-each-use-of-a-model-account-needs-permission.md).
At startup, the distribution moves each installed feature's references, permissions and choices in
one transaction before workers can send. The feature records what it converted alongside the
changes, so an interrupted conversion can start over and a replay keeps the same account IDs. A
feature left out of the distribution keeps its references until it first starts.

The user must approve a use again if nixie cannot establish its earlier permission. Where a rule
cannot be translated exactly, nixie withholds uncertain permissions, keeps restrictions and flags
the rule for review. Earlier charges keep their original totals even when the account is unknown.

## What counts as spending

For a drawing, nixie uses the price saved on the profile for that size, then the account's catalogue
price, then the provider's published default. Changing the model or account clears the price saved
on the profile. A failed catalogue refresh leaves the last successful list available with a warning.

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
