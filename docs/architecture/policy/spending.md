# Spending

nixie spends the user's money on model tokens, on paid tools such as web search, and on purchases
with the user's cards. The user sets each limit once, and nixie stops or asks when it would pass
one, or when it can't count what it spends. nixie writes each charge in the same transaction as the
record of the call, the action or its result, so the ledger never holds a charge without its record.
A paid call that the user approved is the exception, because it reaches its provider before nixie
writes its result and its charge, so a crash between the two leaves the call uncharged. nixie
credits a charge only when it knows nothing was spent. When it can't tell, the charge stands, and
when it can't read a count, the work waits.

A budget is a named dollar limit over a day, a week or a month, kept in nixie's own ledger. A charge
is what one tool call, action or phone call minute takes from one budget, and each budget a request
names takes the full amount. A credit cancels one charge in the ledger, which gives the budget its
room back and refunds nothing. A lift is the part of an allow rule that lets a purchase through
without asking.

The spending stop limits model spend. The model gateway holds a dollar limit for each model provider
and for each [route](./model-gateway.md) that sets its own, and nixie counts the turns. A task run's
meters count the turns and the dollars of one [task run](../../glossary.md). A cap is the most that
a raise of a limit can reach. The seed is the step that puts the definitions repo in force, as
[definitions](../core/definitions.md) describes.

[The model gateway](./model-gateway.md) owns the gateway itself: how it counts each request, its
routes and providers, and the account it charges. [Tasks](../core/tasks.md) owns how a task run
opens and ends, [the decision point](./decision-point.md) owns the checks that pass or ask a call,
[approvals](./approvals.md) owns what the user is asked, and [the action queue](../core/actions.md)
owns how an action's outcome settles.

## Budgets

A budget counts one paid tool's spend, or all spend. Budgets come from three sources.

- The seed puts the budget files of the definitions repo in force.
- nixie builds in a day and a month budget for each paid tool, named `<tool>-day` and
  `<tool>-month`, and the same pair for phone call minutes while calls are on.
- A feature keeps its own budgets, such as the wallet's budget for each card.

A budget file that uses a built-in budget's ID replaces that budget's whole definition, its period
and what it counts included, which is how the user changes a paid tool's limits. When the user
removes that file, the built-in definition comes back, so a paid tool always charges its two
budgets. The seed refuses a budget file whose ID starts with a prefix that a feature keeps, whether
the feature is on or not. The seed puts each edit in force at once, a raise as much as a cut, as
[decision 0016](../../decisions/0016-trust-the-definitions-repo.md) records.

Every period starts at midnight in the deployment's default zone, a week on Monday and a month on
the 1st.

nixie reads a feature's budgets inside each charge's transaction, so a card limit that the user just
changed applies to the next lift charge. The rule parser can't wait for a read, so it uses a list
that each feature refreshes at the server's start and after each change. A refresh rewrites no rule
in force, and a rule whose lift names a forgotten card's budget loses that lift at the next parse of
the rules. The wallet refuses a purchase on a forgotten card whatever the rules say.

## Charges and credits

nixie charges every budget that a request names in one write transaction, or none of them. The
charge checks each budget's room inside the transaction, and the
[single writer](../core/event-log.md) runs one write transaction at a time, so two charges at the
same moment never both fit in the last of a budget. A charge that names a budget nobody defines
writes nothing.

A charge for a paid call that has already run goes past a full budget, because the provider may have
billed and the ledger must show it. Every other charge stops at the limit.

A credit cancels a charge at most once, so a retried transaction never restores the room twice.
Credit only when you know nothing was spent. The ledger that sums charges and credits per budget and
period is a projection of their records, so fix a wrong amount with a credit or a new charge, never
by editing the ledger, which the next rebuild would undo.

| What charges               | When it charges                                      | No charge stays when                                                                           | The charge stays when                   |
| -------------------------- | ---------------------------------------------------- | ---------------------------------------------------------------------------------------------- | --------------------------------------- |
| A paid tool inside a turn  | with the call record, before the tool runs           | the tool errs or refuses and its provider did not bill                                         | the call throws, or the provider billed |
| A paid tool after approval | with the result record, after a room check before it | the tool errs or refuses and its provider did not bill                                         | the call throws, which counts as billed |
| A lifted action            | with the record that queues the action               | the action fails, a Stop cancels it before its first attempt, or it never reached its provider | its outcome is done or unknown          |
| A phone call minute        | after the minute starts, against both call budgets   | never                                                                                          | always                                  |

The user's drop of an action whose outcome is unknown fails the action and keeps its lift charge,
because the purchase may have gone through. nixie charges a started phone call minute at the next
sweep or at hang-up, and when either call budget lacks room, the minute charges nothing and the call
ends.

A purchase that the user approves goes through no lift, so it charges no budget, and a card's budget
counts only what lifts spent.

When a paid tool's budget is full, the model reads that the budget is reached and when it resets,
with no dollar figure.

## Lifts

A lift takes away the ask that a spend always gets at the [decision point](./decision-point.md) when
spend is the only always-ask effect of the call. A call that also widens a rule, raises a budget or
installs a package still asks, and so does a call that its tool marks to always ask. A matching deny
ends the decision before any lift applies. The decision point's later checks still apply to a lifted
call, and any of them can still ask.

A lift sits on an allow rule and names a cost per purchase and one budget, which must count spend. A
lift applies when the call's declared amount is at most the cost per purchase. A tool can narrow
which lifts apply to its call, by naming the one budget a lift may use, such as a card's own budget,
or by barring every lift. Of the matching rules whose lift applies, the rule with the first ID gives
the lift.

A lifted call charges the lift's budget in the transaction that queues its action. A repeat of a
call that already queued an action gets that action back and charges nothing. When the budget lacks
room, nothing is queued, and nixie asks the user with a question that names the budget, the amount
spent, the limit and the reset, or says that the budget is no longer in force. A retry of the call
gets the same question while it stays open. Once the user declines, nixie doesn't ask about the same
purchase in the same task run while the budget still refuses it, and a later call of the purchase
queues once the budget has room.

A rule with a lift that starts inside nixie asks the user in its own risk class, because it widens
what nixie may spend unasked, and [approvals](./approvals.md) owns which answers take a passkey. A
lift from the definitions repo goes in force at the next seed.

## Purchases

The wallet is on while the deployment config holds a `wallet` section. The
[vault](../connectors/credentials.md) keeps each card, and the computer's browser fills the card on
the merchant's page.

A card that the user adds while the wallet is on gets a budget that counts spend over a month. The
user sets its limit when they add or edit the card, and a card added with no limit gets a default.

nixie checks a purchase against budgets in US dollars. A purchase priced in another currency
converts at the latest rate the rate source holds, plus a margin for the bank's conversion fee, and
the merchant still charges in its own currency. With no rate for the currency, nixie refuses the
purchase, because it can't check it against a budget.

A lift passes a purchase only when all of these hold:

- The page shows a total equal to the amount the assistant declared, so the lift checked the amount
  the page charges.
- The purchase does not repeat. A repeating purchase asks, and takes the user's fresh tap.
- The card is not locked. A purchase on a locked card always asks, because only the user's fresh tap
  opens its secret.
- The card has a budget, and the lift is on that budget.

Before the browser fills the card, nixie records that the purchase is submitting. The click can land
before an error reaches nixie, so nixie refuses to retry an attempt that recorded this, and when
such an attempt's outcome is unknown, the user's answer settles whether it paid. An attempt with no
such record never clicked, so its lift charge is credited. The approval binds the card's version and
the page's total, and when the approval captured a total, the browser clicks only while the page
still shows it.

## The spending stop

The spending stop is on while the deployment config holds a `spendStop` section, which routes the
model requests of every turn through [the model gateway](./model-gateway.md). Once a limit is
reached, the gateway refuses the next request, even mid-turn, which a check between steps can't do,
as [decision 0012](../../decisions/0012-spending-stop.md) records. With the section off, nixie
enforces no turn limit across nixie, no route limit and no stop, so only a task run's own limits
bind model spend. Tool, phone call and card budgets apply either way.

A watcher in the server polls the gateway and the turn count, and settles the stop, which means it
writes the records that bring the standing stops in line with what it read. A trip is the record
that starts a stop, and a clear is the record that ends one.

The stop takes two forms:

- The stop for the whole of nixie stands while the gateway doesn't answer past a short grace period,
  while the gateway has lost its count, or once nixie's turn count reaches the day's or the month's
  limit. It holds every task, the conversation included, whatever nixie's pause lets through. Its
  trip pauses nixie with the cause "spending" unless nixie is already paused, and its clear resumes
  only a pause with that cause, so it never resumes what the user or a restore paused. nixie refuses
  a Resume while the stop stands.
- A route's stop or a model provider's stop stands while the gateway reports that it reached its own
  dollar limit for the day or the month. It holds only the tasks whose turns run on that route, or
  on any route of that provider, and never pauses nixie. Its trip sends the user one notice, and its
  clear writes a wait notice to each task it held, with no dollar figure.

A server that finds no answer from the gateway at its start still starts, and trips the stop at the
first poll that still finds none. A lost count keeps the stop standing until an operator clears the
mark on the gateway. The server refuses to start beside a gateway that counts its periods in another
zone, because the two would reset at different midnights, and the watcher treats such a gateway as
no answer.

nixie counts a turn for each turn-end record, in the conversation, in tasks and in worker runs
alike, an interrupted turn's record included. A turn that a crash cut off before its record misses
the count, though the gateway counted its dollars. The count sits in time buckets whose length
divides every zone's offset, so a day in any zone is a sum of whole buckets. At each start, nixie
counts the turn records that the count missed, such as those an older release wrote after a
rollback.

A step checks the turn count before its turn, and either the step or the watcher can trip the stop.
A stop that stands takes no second trip for the same cause, and a stop whose cause changed clears
and trips again in one transaction.

Each read of the gateway takes a place in line before it goes out, and a settle writes no route or
provider stop from facts older than the last settle's. For the stop of the whole of nixie, the
settle reads the turn count, the day and today's raise again inside its transaction, so a poll that
read before a raise or before midnight can't put back a stop that the raise or the new day cleared.
That stop still takes the gateway's silence or lost count from the poll's own read, which can be
older. Take a place in line before any new read that settles the stop.

## Raising a spending limit

A raise from the client sets today's limits to a new total, never adds an amount, and never lowers a
total that an earlier raise set, even when two raises land at once. It names a route's or a
provider's dollars, the turns, or both, and stays at or under the day's caps. nixie refuses a
route's or a provider's raise for a day that has ended, and a raise of a route with no limit of its
own, because its provider's limits bind it. The client's raise needs a signed-in device and no
passkey.

A raise writes nothing when the gateway doesn't answer nixie's first read of its status. A raise of
dollars then goes to the gateway before nixie records it. When the gateway refuses, nixie records
nothing, because the record's turns would raise the turn limit that only nixie enforces. When the
gateway doesn't answer the raise, the record stands, and the watcher sends the raise again at each
poll that day whose status still shows a lower day limit.

An operator can raise today's turns past the day's cap through the host API. A route's or a
provider's dollars pass their cap only through the gateway's own host command. A correction of a
period's count, such as a reset to zero, goes to the gateway first. When the gateway doesn't answer,
nixie records nothing, though the gateway may have applied the correction.

## A task run's meters

A started task's or a task definition's task run can carry a limit on its turns, a limit on its
dollars, and a cap on calls to each paid tool. The conversation has no task runs, so only the
spending stop binds its turns.

A task run's dollar meter is fixed when the task run opens. Behind the gateway, its dollars are the
gateway's count of each sandbox it used. Without the gateway, the runner prices the guest's model
calls with the profile's prices and keeps its own tally. A task run that opened on the gateway's
count fails its next step on a server without the gateway. A task run whose start record names no
meter, from a release before meters, moves to the gateway's count on a server with the gateway.

Behind the gateway, a step runs its turn only after it has read the sandbox's count and set the
sandbox's limit at the gateway to that count plus what the task run has left, or cleared the limit
for a task run with no dollar limit. When the gateway doesn't answer the read or doesn't take the
limit, the step holds. So no turn runs that the meter can't place, and the gateway refuses the
turn's requests once the task run's dollars are gone. After the turn, whether or not it threw, the
step reads the count again. A refusal at the sandbox's limit since the step began ends the task run
at its dollar limit, even when the turn threw.

A task run's dollars are, for each sandbox, its highest count less its count when the task run
began, or less zero for a sandbox first read later, plus what its worker runs charged. A read writes
without checking the task's lease, so a step that lost its lease still counts what its turn spent. A
worker run sets aside dollars from what its calling task run has left, and gives the reservation
back as it unwinds, keeping what it charged. When the gateway doesn't answer the worker run's last
read, the calling task run pays the worker run's planned dollars, because the guest's own tally can
miss spend.

A task run's end record commits only after each gateway sandbox that the task run used has a read
for the end, and each answered read commits on its own. A step's end attempt reads every sandbox
again, because a sandbox may have spent since an earlier attempt's read, and tries again until the
gateway answers or the step loses its lease. A claim that would end an idle task run accepts an end
read that an earlier attempt saved, and claims nothing while a sandbox lacks one. A sandbox that the
gateway no longer holds keeps its last count, since no later spend can land on it.

Without the gateway, the runner's tally lives in memory between its reads at a step's start, at a
worker run's end and at the step's end. A crash loses the tally since the last of those reads, so
those dollars count nowhere.

## Task limits and raises

A step that finds its task run at a limit runs no turn. The task run ends and the task holds, and in
the same transaction the report's target, or the task's starter, gets a notice while it hasn't
finished, unless the report already wakes it. nixie refuses a Resume or a Restart of a held task, so
it runs nothing until an operator raises its limits through the host API. The client has no task
raise.

nixie refuses a raise of a task that no limit holds. A raise must raise at least one limit, lower
none, and add no limit to a meter that had none. It sets new totals for the task's work since its
newest restart, so the task run that carries on gets the totals less what that work used. A later
restart gets the full totals of the newest raise. A raise also resumes the task, except one that the
user stopped, which stays stopped for a restart.

When the task's sandbox has a limit at the gateway, the raise commits before nixie sets the new
limit, because a limit set first would let the sandbox spend past a raise that failed to commit.
nixie then sends the limit until the gateway takes it. It stops once a newer read of the sandbox has
replaced it, because the next step sets its own limit from that read, or once the gateway no longer
holds the sandbox.
