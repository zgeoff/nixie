# Workers that wake on a commit

- Find the workers that wake on a commit with `git grep wakesOn`. Expect such a worker to do its
  work when another writer commits an event of a kind its `wakesOn` names, or an event on a subject
  of a type it names. It sleeps through every other commit and through its own, with one exception.
  When a hold on everything, such as a pause, kept a round from running, the next commit wakes it.
- Expect every worker to do its work at the due time its last round returned, or after `everyMs`
  when that comes first.

## A feature's worker

Test it through `startTestDistribution`, which runs every worker. Never run a worker by name there,
because the test would pass while nothing in the product ever wakes it.

- To test that a commit wakes a worker, call the operation that commits, leave the clock still, and
  assert what the worker did.
- To test that a worker starts work when it comes due, `advanceTo` the due time, then assert what it
  did.

## A kernel or core service worker

Test it beside its code, on `startTestHost`.

- To test one round of a worker's work, leave `startTestHost` at its default, which starts no worker
  loop. Call `runWorker`, and check the due time it returns.
- To test that a commit wakes a worker, pass `workers: 'running'` to `startTestHost`, leave the
  clock still after the commit, and await `waitForQuiet`. When you move the clock, the test passes
  even if only the timer woke the worker.
- To test that a worker sleeps through a commit, call `recordStatements` on the test host's `store`
  before the commit, await `waitForQuiet` after it, and check that no recorded statement reads the
  worker's table.
- To test that a worker starts work when it comes due, pass `workers: 'running'`, `advance` the
  clock to the due time, then await `waitForQuiet`.

## Workers on a whole nixie

- On a host from `startAssistantTestHost`, move time with `advanceClock`, then `waitFor` the result.
  Never use `waitForQuiet` there, because it can return while real I/O is still under way.
- When you change what wakes a worker, run each e2e, docker or browser test file that starts nixie
  or a kernel host, by name. Neither the pre-push hook nor a pull request runs them. Find them in
  the output of this command, and count a file whose child starts the host:

  ```bash
  git ls-files 'apps/nixie/e2e/*.test.ts' 'apps/nixie/*.docker.test.ts' 'apps/nixie/*.browser.test.ts'
  ```
