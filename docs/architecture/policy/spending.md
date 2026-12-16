# Spending

Nixie checks spending limits where it can stop the work. It can charge for work that fails. Nixie
can stop model work across the deployment or on the routes that have reached their limits. A task
run can use up its own allowance while the deployment still has room. Paid tool calls need both
permission to run and room in a separate budget ledger.

Before you change how nixie checks limits or accounts for spending, read the relevant section with
the code open. Trace where nixie checks the limit and records the cost. Check your change against
the rules in that section.

A route is a model gateway path that counts toward its provider's shared allowance. A budget is a
dollar limit for a period.

See the [model gateway](./model-gateway.md) for model requests and provider accounts, the
[decision point](./decision-point.md) for tool checks, and [approvals](./approvals.md) for how nixie
binds the user's approval to a call.

## Deployment caps

When the spending stop is enabled, the gateway can refuse model requests inside a turn. In that
mode, reject local model credentials and profile URL paths on the server because they can bypass
gateway accounting or obscure the sandbox name. Use the server's configured time zone for the
gateway. Start each period on its first local day. The gateway checks recorded spend at admission,
so requests already in flight can take the count past the limit. The server holds tasks that try to
use a route with a spending stop. The gateway counts spending from each route toward its provider's
allowance. While a provider's spending stop is active, the server holds tasks that try to use its
routes.

For the deployment's day and month turn limits, count committed assistant turn ends. A failed turn
can use dollars without leaving a turn-end record. Keep the turn check ahead of approved calls so a
held step leaves those calls queued. The server rechecks the count in the write transaction before
stopping work because a raise or period reset can make the earlier count stale. Hold model work
across the deployment if the gateway loses its accounting or stays unreachable. If the gateway stays
unreachable from startup through the first poll, the watcher stops model work on that poll. The user
cannot resume a task past a deployment stop.

The user can raise the daily total from the client up to the configured cap. The gateway rejects a
dollar raise for a stale period or a route without a limit of its own. Keep the higher total when
the user submits a lower raise for the same day. The host can raise turns above the cap and the
gateway has its own host override for dollars. Keep a raise whose dollar update went unanswered so
the watcher can resend it. If the gateway refuses a raise, leave the totals as they were, including
any turn total in the request. To correct a count, replace the named gateway count for the period.
The correction can clear the stop once the applicable limits have room.

## Task run allowance

Pin the limits and accounting source when starting a task run. The runner checks the task run's turn
and dollar use before the step starts model work. For a task run with a dollar limit, the gateway
meter sets the sandbox's limit from its count and the remaining dollars. Hold the step when the
runner cannot read the count or confirm the limit. If a step throws after the sandbox refuses a
request at its dollar limit, the runner can end the step as a spending stop. Use only refusals
recorded at or after the step began. With the records meter, the runner prices reported calls and
interrupts the turn when the allowance runs out. If the user raises the allowance, subtract the
amount spent on that work from the new total. Restore the full allowance when the user restarts the
task run. Set `models.limits.modelCallsPerTurn` in the config to cap the model requests in one turn
of a task, 100 by default, so a model that loops on tool calls stops.

## Charging a turn

Keep the task run's dollar accounting independent of the turn's result. Once the runner starts the
conversation step, read the meter when the step returns or throws, including after an interrupt or a
limit exit. If the gateway read succeeds, write the reading even if the step lost its lease. For a
task run pinned to the records meter, save the priced tally plus compaction spend reported in the
step result. The gateway meter can pick up calls absent from the guest's reports. If an end-of-step
read goes unanswered, keep the last count. For a gateway-metered task run, wait for final reads of
its metered sandboxes before ending the run. If the gateway reports that a sandbox is gone, keep its
last count.

For each sandbox, subtract its count at the start of the task run from its highest count. Use zero
if there is no starting count. Replace the total on a meter read so a later read or rebuild cannot
add the same dollars again. For older task runs that still price records, count the larger amount
when a failure tally and a turn record describe the same spend.

The gateway settles each billable reply at most once across stream end, cancellation and shutdown.
It prices complete usage or estimates possible spend it can bound. The gateway skips the charge when
it settles an upstream error response or an error event before the model reply begins. If the
gateway cannot bound or save possible spend, it treats the count as lost and refuses further model
requests.

## Budget ledger

The budget ledger counts millionths of a US dollar by budget ID, period kind and local period start.
Record which budget row each new charge changed so a credit restores room to that period even after
a reset or budget change. For charges that require room, check and charge the whole amount across
the caller's budgets in one write transaction, refusing the full charge if any budget is undefined
or lacks room. A charge can fill a budget exactly.

The user's paid tool budget definitions take effect when nixie loads them, including raises and
period changes. Use the user's definition when it has the same ID as a built-in budget. Charge paid
tool calls to the tool's day and month budget IDs.

Charge before making a direct paid tool call, and credit the charge when recording an error or
refusal without reported billing. Keep the charge when a throw leaves billing uncertain. For an
approved paid tool call, recheck room before making the call and record billable spend with the
result. Allow the charge to overdraw a budget that filled during the call because the provider may
have already billed. For live phone calls with a price, charge the budgets for each minute started
and end the call if the budgets cannot cover the next minute. See
[phone calls](../channels/calls.md).

## Lifts

A matching allow rule can waive approval. Reuse an open action for the same call. Credit the charge
if a stop cancels the action while it is pending. When the outcome is unknown, keep the charge even
if the user drops the action because the purchase may have gone through.

## Wallet and purchases

The wallet requires the vault for card secrets and the computer for checkout. Read approved spend
from purchase records. When the user forgets a purchase, erase the item text and keep the amounts.

The wallet prepares a payment from the live browser tab and binds the page address, origin, observed
total and card version to the call. Refuse the payment if the amount is unusable or the wallet
cannot resolve the card or tab. Apply a conversion margin when converting a purchase to US dollars.
Require a fresh passkey tap to approve a purchase with a locked card. Ask the user to approve a
payment whenever an earlier purchase of the same amount from the same merchant is unconfirmed, even
when a rule allows it, because the earlier one may have charged the card. Stop asking once the user
marks that purchase as never charged. Ask too when the page shows no total the wallet can read,
because nothing on the page then checks the declared amount. Accept a bare `$` total when the
declared currency's symbol is `$` and the amounts match. Ask about the payment unless the declared
currency is US dollars, because the page doesn't say which dollar it charges.

The broker passes card values from the vault to the browser without exposing them to the assistant.
Before filling, the browser refuses a changed page, unsuitable card fields or a form action outside
the allowed origins. If the wallet found a total during preparation, the browser checks that total
again before clicking to submit. Refuse the payment if the card version changes or nixie restarts
and loses the prepared checkout.

Record that submission may happen before sending the fill to the browser. The wallet refuses to
retry an unknown attempt with a submission record because the merchant may have charged the card
before a crash or despite an unclear result. If the outcome is unknown and submission was recorded,
write any missing purchase record when the user confirms that payment went through or drops the
attempt. Skip the purchase record if the user confirms that the payment did not go through. See
[actions](../core/actions.md) for how the queue settles an unknown outcome.

The user cancels a repeating purchase at the merchant before marking it cancelled in the wallet. The
wallet refuses to mark an unknown or one-time purchase cancelled.
