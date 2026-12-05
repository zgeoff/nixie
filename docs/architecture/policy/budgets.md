# Budgets

A budget limits how much one kind of spending may cost in a period. nixie checks a budget before a
paid tool call or a purchase goes out, so a loop or a runaway task stops at the limit. The
[budgets module](../../../modules/budgets/) owns the ledger. The [policy](rules.md) module parses
the budget files and the `lift` field of a rule, and [the decision point](decision-point.md) passes
a purchase that a lift covers. Model spending has its own limits in
[the spending stop](spending-stop.md). The [budgets design](../../design/platform/policy/budgets.md)
holds the parts not built yet.

## The budget format

A budget file under `budgets/` in the definitions maps each budget ID to its budget. An ID is a slug
such as `shopping-month`, and it belongs to one budget across every file; a repeated ID refuses the
seed and names both files. The definitions read budgets from format 5, as
[the definitions format](../core/definitions.md#the-definitions-format) describes.

| Field    | Holds                                                         |
| -------- | ------------------------------------------------------------- |
| `counts` | `spend`, or `tool:<name>` for the calls of one paid tool      |
| `limit`  | The most the budget allows in one period, in dollars, above 0 |
| `period` | `day`, `week` or `month`                                      |

The parser converts the limit to whole micros (millionths of a dollar) once, with
`Math.round(dollars * 1_000_000)`, and the ledger holds integers only. The format is committed as
the JSON Schema `definitions-budgets.schema.json`, generated from the schema the parser uses.
`bun run --cwd apps/server policy-schemas` rewrites this file and the rules schema, and a test fails
while the committed file differs. A release uploads the rules schema and leaves this one in the
repo.

A budget ID that starts with a prefix that a feature reserves, such as `card-` for the
[wallet](../connectors/wallet.md#card-budgets), is refused with the file that holds it, because that
feature makes those budgets itself.

A period starts at local midnight in the time tool's default zone: a day at each midnight, a week on
Monday and a month on the first. The refusal text and the client show the next start as the reset.

## Budgets that features fill

A feature that keeps a budget for each of its items, such as the wallet for each card, fills a core
list of budgets. The list holds a source for each feature that is on. A source gives the budgets
that exist now, both as the list it last read and as a read through the caller's own database
handle. The server empties the list when it starts and reserves the start of the feature's budget
IDs, such as `card-`, whether the feature is on or not. Each feature adds its source when its part
starts and removes only its own source when the server stops.

- The rule parser reads the list beside the budgets that the definition files define, so a lift that
  names a feature's budget parses once the budget exists.
- A lift that names a budget with a reserved prefix that no source lists, such as the budget of a
  forgotten card, loses its lift when the definitions load, so the rule stays and a spend that it
  covers asks.
- A mandate and an edited proposed rule are refused when a lift names a budget that has a reserved
  prefix and is not on the list, also while the feature is off.
- The ledger reads a feature's budgets through the handle of the charge or the read that needs them,
  so a charge right after a change to a limit takes the new limit. The ledger takes each budget's
  limit and period from that read, as it takes a paid tool's built-in budget from its own list. A
  budget that has left the list is unknown to the ledger. Until the definitions load again, a rule
  whose lift names it can still pass stage 4, but its charge at the queue fails, so the call asks.

## Budgets in force

The seed compares each budget with the one in force, as it does for a rule, and applies each edit at
once, as [rules in force](rules.md#rules-in-force) explains. The seed record lists each edit with
its class:

- A new budget, a removed budget and a lower limit narrow, except as the next two lines say.
- A higher limit, or a changed period or counts, widens the budget.
- A budget that raises the built-in limit of a paid tool widens too.

The `budgets_in_force` table holds each budget with its limit in micros, its hash and the sequence
of its last change. The seed record holds the repo's budgets. A log reset keeps the table, as it
keeps the rule store.

## The ledger

nixie builds the ledger from the records `budget.charged` and `budget.credited`, which sit on no
thread. `budget.charged` holds the budget, the start of its period, the amount in micros and what
the charge is for: a tool call or an action. `budget.credited` refunds one charge. The
`budget_charges` projection keeps one row per charge and marks a credited one, and the
`spend_ledger` projection keeps the spent micros of each budget in each period, as
[metering](metering.md#the-spend-ledger) describes. A credit changes the ledger once, so a retried
transaction never gives the money back twice. A task run's row and a worker run's row follow their
own records, as [the task meter](metering.md#the-task-meter) describes.

A charge lists every budget it touches and lands in one transaction, or does not land. Every write
goes through the one writer, so two charges at the same moment never both fit in a budget's last
room. A charge that does not fit returns the first budget without room, with what it spent, its
limit and its reset. Only the charge of an approved paid call can take a budget past its limit, as
[paid tools](#paid-tools) describes.

## Paid tools

A tool that costs money for each call sets `paid: { priceMicros }` in its definition, and runs
direct. `priceMicros` is a number, or a function of the input for a tool whose price depends on it.
The tool's `check` can refuse the call first, and a refused call charges nothing. Each paid tool has
the built-in budgets `<tool>-day` at $5 and `<tool>-month` at $50, and a budget in the definitions
with the same ID replaces one. A [voice call](../channels/calls.md#price-and-budget) charges the
same way, per minute, against `call-day` and `call-month` at the default limits. `image.draw` has
its own limits: `image.draw-day` at $2 and `image.draw-month` at $20, and its cost never counts
toward the spending stop. `audio.listen` has `audio.listen-day` at $1 and `audio.listen-month` at
$10. `run-tool-call` charges both in the transaction that writes the call's `tool_called` record,
before the provider sees the call, so the record and its charge commit together or not at all. A
call the user approved is the one exception, as the last item says:

- At the limit, the call returns `budget reached: web.search-day. Resets at midnight.` to the model,
  with no dollar figure, and the provider gets nothing.
- A tool that answers with an error, or with a refusal code, did not spend, so its charges are
  credited in the transaction that writes the call's `tool_result` record. An error that sets
  `billed`, because the provider answered before the error, keeps its charges.
- A tool that throws leaves an unknown outcome, so its charges stand.
- A call that the user approved from a held action has its call record from earlier. Before the
  provider sees the call, the cap and the budgets are checked and nothing is written. The charge
  then commits in the transaction of the result record, so the result and its charge commit
  together, and a call that errors with no bill charges nothing. The charge can take a budget past
  its room when another call filled it since the check, because the provider has already billed.

A paid tool can also set a call cap, a limit on the count of its calls, such as the search tool's
[daily call cap](../connectors/search.md#the-daily-call-cap). The charge's write transaction first
checks the cap, then charges both budgets, then counts the call, so a call passes both limits or
neither. When both are full, the cap's refusal wins. A call that is counted stays counted when the
tool errors, because nothing credits the count.

The [client](../channels/client.md) shows the last refusal in a notice beside the spending-stop
notice.

## Lifts

A lift on an allow rule passes the purchases that [stage 4](decision-point.md#the-stages) otherwise
asks about. The rule's `lift` field holds `perAction`, the most one purchase may cost in dollars,
and `budget`, the ID of a budget that counts `spend`. The parser refuses a lift on an ask or a deny,
a lift of a budget that does not count `spend`, and a lift of a budget that neither a file nor a
feature's source defines and that has no reserved prefix. A lift of a budget with a reserved prefix
that no source lists loses its lift, as [budgets that features fill](#budgets-that-features-fill)
says.

Stage 4 reads the amount from the tool's declared `amount` argument. A purchase passes when it has
the `spend` effect and no other always-ask effect, its amount is above 0 and at most `perAction`,
and its prepared call's `canLift` is not false. The amount of a tool that prices its call in its
prepare step is the one that step set, and the decision before each attempt reads it again from the
amount that the lift charged. A tool's prepare step sets `canLift` to false for a call that no lift
may pass, and the call then asks as any spend with no lift does. A call that sets nothing leaves the
lift as it is, and core never names the tool that sets it. When several lifts cover the call, the
lowest rule ID wins. The decision records the rule, the budget and the amount in micros. A lift
passes only stage 4, so the later stages still apply to the call.

The charge happens at the queue, not at the decision. `createAllowedAction` charges the lift's
budget in the transaction that writes `action.queued`, for that action. When the charge does not
land, the queue writes no action. The call instead becomes an always-ask proposal whose record holds
the sentence that names the budget and its reset, and the model hears that the call waits for
approval.

A charge goes back in the transaction that settles the action without a purchase:

- A failed action gets its charge back, whatever wrote the failure: a refusal, a rule deny, a held
  action the user declined, let lapse or approved after its deadline, or an unknown outcome the user
  says did not happen. A held action that the user approves in time is released and keeps its
  charge.
- A claim or a restart fails an action whose attempt a feature says never reached its provider, and
  gives its charge back, as [unknown outcomes](../core/actions.md#reconciling-an-unknown-outcome)
  says.
- A Stop that cancels the action before an attempt credits the charge in the Stop's transaction.
- An unknown outcome stays charged until the user says it did not happen. Dropping it keeps the
  charge, because the money may have left.

A purchase that the user approves from an ask is not charged, because no lift allowed it and only a
lift charges at the queue.

## Changing a lift or a budget

Adding a lift, raising its `perAction` or pointing it at another budget widens the rule, by
[the widening check](rules.md#the-widening-check). Removing a lift or lowering `perAction` narrows.
A widening made inside nixie, such as an edited proposed rule or a mandate, asks for approval in the
lifting risk class, and so does a rule that names an always-ask effect. A widening from the
definitions repo applies at the next seed and skips that class.

## Commands

`nixie budgets list` prints each budget with its counts, limit, period, what its period has spent
and its reset, as JSON. `nixie budgets ledger <budget_id>` prints the charges of one budget in its
period, with what each is for and whether it was credited, and fails for an ID that no budget
defines. Both are [host commands](../deployment/host-commands.md#budgets).
