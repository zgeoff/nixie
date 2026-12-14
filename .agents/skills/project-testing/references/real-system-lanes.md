# Lanes that need a real system

- Run the `*.imp.test.ts` suites by hand, with the
  [imp isolation runbook](../../../../docs/runbooks/imp-isolation-tests.md). Each needs a real impd,
  the daemon that runs each sandbox in a VM called an [imp](../../../../docs/glossary.md), on a host
  with `/dev/kvm`. The suites skip until the runbook's variables are set. A suite that skips has not
  passed.
- Keep a `*.imp.test.ts` suite for what only a real impd shows, such as an imp that reaches the
  model host through the broker. Test every other case of the imp adapter in the unit tests, on
  `startTestImpd` from `@impz/testing`, which needs no `/dev/kvm`.
