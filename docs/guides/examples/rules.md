# Example rules

With a rule, you choose whether nixie allows an action, asks you first or refuses it. nixie comes
with starter rules, which you can read and change on the "Rules" page. For each example, press "New
rule", fill in what the table lists, and leave the other fields empty. The last example has a form
of its own. The names and places are invented.

Before you save a rule, try it under "Test the draft": give an operation such as `mail.send`, and
press "Test" to see what the draft would do. You need your passkey to save a rule that gives nixie
more freedom.

## Send mail to one person without asking

| Field           | Value                      |
| --------------- | -------------------------- |
| Name            | `mail-to-sam`              |
| What nixie does | Allow it                   |
| Actions         | `mail.send`                |
| Places          | `address sam@shop.example` |

To cover several people, add each one as "Known" on the "Places" page instead. A starter rule lets
mail and texts through to everyone there.

## Ask before each new fact

| Field           | Value                                           |
| --------------- | ----------------------------------------------- |
| Name            | `ask-before-memory`                             |
| What nixie does | Ask me first                                    |
| Actions         | `memory.remember` and `memory.edit`, one a line |

With this rule, nixie also asks before an agent saves a fact while working in another thread.

## Ask before one agent sends mail

| Field           | Value             |
| --------------- | ----------------- |
| Name            | `ask-before-mail` |
| What nixie does | Ask me first      |
| Agents          | tick the agent    |
| Actions         | `mail.send`       |

With this rule, nixie asks before that agent sends mail. Leave each agent unticked for a rule that
covers every caller. A rule that asks or refuses for your first agent covers each agent you add
later too. When the assistant writes the rule, it names each agent by its agent ID.

## Keep a topic out of memory

| Field           | Value                                                 |
| --------------- | ----------------------------------------------------- |
| Name            | `no-health-in-memory`                                 |
| What nixie does | Refuse it                                             |
| Actions         | `memory.remember`                                     |
| Checks          | press "Add a check": argument `topic`, value `Health` |

The assistant picks the topic of a fact, so this rule stops only a new fact whose topic is exactly
Health.

## Ask before one site

| Field           | Value                  |
| --------------- | ---------------------- |
| Name            | `ask-before-harbour`   |
| What nixie does | Ask me first           |
| Places          | `host harbour.example` |

To keep nixie away from a site for good, add it as "Blocked" on the "Places" page.

## Let the assistant forget notes

nixie can't undo a forget, so nixie asks before the assistant forgets a note. With this rule, the
assistant can forget a note in the notebook without asking.

| Field           | Value             |
| --------------- | ----------------- |
| Name            | `forget-notes`    |
| What nixie does | Allow it          |
| Actions         | `notebook.forget` |
| Places          | `nowhere`         |

## Let a tool server work

| Field           | Value           |
| --------------- | --------------- |
| Name            | `garden-server` |
| What nixie does | Allow it        |
| Places          | `server garden` |

With this rule, the assistant can use every tool of the [tool server](../tool-servers.md) that you
named `garden`. To allow one tool, write its name in "Actions" too, such as `garden.water`.

## Give freedom for a while

A mandate is a set of rules that ends by itself. On the "Rules" page, press "Start a mandate":

| Field   | Value                                                                             |
| ------- | --------------------------------------------------------------------------------- |
| Title   | `Sort out the garden bookings`                                                    |
| Actions | `mail.send`                                                                       |
| Places  | `address bookings@hedges.example` and `address office@slates.example`, one a line |

It ends at the next midnight. To choose another end, however far off, fill in "Ends", which is in
your time zone. Then press "Start the mandate", and use your passkey. To stop it early, press "End
now", or tell the assistant to end it.

The assistant can propose a mandate for you to approve:

```text
Sort out the garden work with bookings@hedges.example today. Ask me once for all the mail you need to
send them.
```
