# 0012: nixie shows what things cost, and stops nothing because of a price

- Date: 2026-10-09
- Updated: 2026-12-29
- Decided by: the user
- Status: decided

## Decision

nixie records what each model request and each use of a paid tool costs, and shows it. Nothing in
nixie stops, waits or asks because of what it has spent: a task has no limit on its turns or its
dollars, a paid tool has no allowance, and nixie keeps no total to stop at. A model or a paid tool
whose price nixie doesn't know shows its cost as unknown, and goes on. Caps at your providers and
your bank limit the money.

Two limits stop a loop, and neither counts money. A task's turn makes at most 100 model requests.
Threads wake each other at most 20 times in a row, and you change that number on the tasks page
while nixie runs. When nixie works [without tasks](0081-conversation-and-work.md), a turn has no
request limit, and the wake limit stays.

A [rule](0004-rule-engine.md) that you write can still name a price, such as "allow this when it
costs at most $5". It decides one action by that action's own price. The
[rules page](../architecture/policy/rules.md) says how a rule reads an unknown price.

## Why

- A cap at the provider holds for every charge. A copy in nixie sees only what nixie spends, and
  drifts from it.
- A limit in nixie stops work that you want done, and gives you one more thing to manage.
- Seeing the cost is enough to change a model, a schedule or a cap.

## Rejected alternatives

| Option                                                          | Why not                                                                            |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| A limit on turns and dollars for each task                      | It stops good work halfway, and you have to raise it. The loop limits stop a loop. |
| An allowance for each paid tool                                 | The provider's cap already does this.                                              |
| Hold a task when its model's price is unknown                   | A missing price says nothing about whether the work should go on.                  |
| A second spending meter in the kernel                           | Caps outside nixie already cover overall spending.                                 |
| The gateway enforces every limit, with the provider's as backup | The two limits drift, and the provider sees charges the gateway misses.            |
| Rely on the model SDK's budget cap                              | It is one more cap in nixie, with the same faults.                                 |
