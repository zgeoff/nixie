# Declare an erasable kind

Follow these steps when a record kind gains erasable fields, or when you add a record kind that has
them. A kind that skips a step fails the type check, a test or CI, so no forget can miss it.
[Forgetting](../architecture/core/forgetting.md#erasable-fields-and-the-key-store) gives the rule
that these steps keep.

1. Add the kind to `ErasableRecordKinds` in the module that owns it, beside its entry in
   `RecordKinds`. The log takes erasable fields only for a kind in that interface.
2. Add the kind to one list of `recordKinds` in a store's erasable descriptor:
   - `erasable`, when the store's own forget takes the record, as an item's forget takes the item's
     records;
   - `forgettable`, in the module's record descriptor, when a forget of one record may take it;
   - `unforgettable`, when no forget may take it.
3. Add the kind, with the names of its erasable fields, to the list in the server's record kind
   test, in the `part` folder of `apps/server/src`. The type check fails until the kind is there.
4. Write the contract's list of forgettable kinds again. Never edit that list by hand, because CI
   fails on a list that differs from the descriptors.

   ```bash
   bun run --cwd apps/server forgettable-kinds
   ```

5. Run the test from the repo root.

   ```bash
   bun run test apps/server/src/part/server-record-kind.test.ts
   ```

   Expect: every test passes. A kind in two lists or in none fails the first test.
