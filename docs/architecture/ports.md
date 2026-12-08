# Ports

A port is an interface that one module owns and that several providers can implement. This doc holds
the rules for ports, providers and adapters, and lists where the code departs from them.
[The code layout](code-layout.md) covers the packages and the boundary tags that the rules rely on.

## The terms

- A **port** is an interface that one module owns and that a provider implements.
- A **provider** is one implementation of an interface. A real provider does the work in a release.
  A fake provider stands in for it in a test.
- An **adapter** is a provider that reaches a system outside nixie from the server, as a package of
  its own. An outside native runtime, such as the ONNX runtime, counts as an outside system.

## When a port fits

- Plug each outside service that the server reaches in as an adapter, behind an interface that a
  nixie module owns. nixie's core never names an outside service or an optional feature. The rule
  covers a service that nixie reaches as a client, with an account, a credential or an API of that
  service. A core module may know how a public web address is shaped, as the web fetch tool's
  [known sites](connectors/web-fetch.md#known-sites) rules do, because such a rule reads an address
  that the user or a page gave and needs nothing from the site. Each optional feature is on only
  when the deployment config switches it on, and the config key of a feature that is off leaves no
  trace in nixie. A key that picks a test-only provider is allowed under rule 7: the sandbox
  config's `adapter` key, `imp` or `test`, is one. Read
  [Feature switches](deployment/server.md#feature-switches) for the switches and the two checks that
  hold the rule.
- Search has `SearchProvider` and one real provider, so the config has no provider key for search,
  and its `search` section turns the feature on. The `search-kagi` adapter holds Kagi's API URL, its
  credential label and its price, and the config's `api_url` and `price_micros` override them.
- Listen has `AudioListener` and one real listener, so the config has no provider key for it, and
  its `listen` section turns the feature on. The `audio-gemini` adapter holds Gemini's API URL, its
  model and its two prices, and the config overrides each.
- Each image adapter holds its provider's API URL and where the key goes. An image profile's
  `provider` is any string in the connectors module, and the composition root refuses an ID that no
  adapter has, at config load.
- The memory checker's model has no port: the `checker` role needs `structured-output`, and only the
  Agent SDK harness declares it.
- The backup schedule and the definitions poll each run their own loop on the clock. Every other
  periodic sweep, such as memory's lapse sweep, runs on `startSweep` in `libs/clock`. So does the
  shared proposal sweep, which lapses the proposals of every family.
- The key store and the backup target have no interface: the key store has one implementation, and
  the backup job's one client reaches each storage backend itself.

## The rules

1. The module that calls an interface owns its type. When the caller cannot depend on the provider's
   module, the composition root passes the provider in, as for `ConversationMemory` and `ReadPage`.
   The caller states what it needs, so a provider changes without a change to the caller.
2. A provider that reaches an outside system from the server is an adapter package named
   `<interface>-<system>`, for any interface a module owns. A provider that reaches nothing outside
   lives in its module. One package then holds all of nixie's code for one outside system. A
   provider that reaches its system from inside a sandbox is a guest: its contract is its message
   types in the wire lib, and its host-side record lives in the module that owns the interface. A
   guest imports only libs, so it cannot import a module's interface.
3. An adapter imports only the module that owns its interface, plus libs, and review enforces it,
   because the boundary tags allow any module. An adapter that imports a second module ties 2
   domains together through an outside system.
4. The composition root constructs each adapter and passes each provider between packages, and a
   module never imports an adapter. One place then wires the providers. A test suite may build an
   adapter, and a provider that lives in its interface's package sits in a table there, as the
   harness records and the usage dialects do.
5. One package imports each outside system's client, and the `import-zones` lint rule enforces it.
   An adapter that brings a client adds its zone. A second importer would bypass the adapter and its
   tests.
6. The fake lives with its interface. The handlers that mock an outside API live in their adapter's
   `./mocks` export, and `libs/mock-server` holds only the shared server they register on. A
   caller's test needs the fake and never the adapter, and a mock imitates one outside API.
7. The composition root builds a test-only provider only when `NIXIE_TEST_BUILD` is set, and a
   release fails its config load on one. The process sandbox isolates nothing, so a release must
   never start with it.
8. A provider declares what it can do, and nixie fails the config load on a config that asks for
   something undeclared. A read that only gathers evidence returns a typed `unsupported` at the
   call, and a task's limits are outside the rule, because `task.start` sets them. A config load
   fails before any turn, and a failure mid-turn costs a turn.
9. Outside the composition root, a caller never branches on a provider's ID or name, and reads what
   the provider declares. A branch on a name is code to edit for each added provider. The
   composition root picks a provider by its config key, and that is the exception.
10. A port's providers are listed once, in the module that owns it, and every schema, union and
    message derives from that list. A second list in the wire lib, which a guest needs, is allowed
    only with a test that fails when the lists differ. A second hand-written list falls out of step.
11. A behaviour every provider shares is written once, as a wrapper around the port or a step every
    call passes. With a copy per provider, one copy goes wrong alone.
12. The design of a provider that runs in another image or process has a table of release pairs, and
    nixie stops on a pairing the table lacks. The 2 sides deploy and roll back apart.
13. A port with 2 real providers has one shared contract suite over each real provider and the fake,
    added in the pull request that adds the second real provider. Only a shared suite proves the
    providers agree.

## Where the code breaks a rule

The code breaks a rule in these places. New code follows the rules.

- `RunCheck`, which the skills module calls, lives in the sessions module, its provider (rule 1).
- `isTestSandbox` in the sandbox module checks `adapter.id === 'process'`, and the sessions module's
  `buildGuestCommand` calls it (rule 9). The server's web fetch and computer starts call it too,
  inside the composition root, where rule 9 allows it.
- Two harness unions are written by hand: the wire lib's turn profile schema in `host-frame.ts` and
  its session point schema in `session-point.ts`. Each names only an `agent-sdk` member, and neither
  derives from `harnessIDs` (rule 10).

The wire lib's `harnessIDs` is a second list of the models module's `harnesses`, which rule 10
allows: a test in the models module fails when the two lists differ.

A core module never depends on a feature module. It names a feature ID only in that feature's own
code, or in an ordinary word that matches a feature ID by chance. `chex name-leaks` checks the rule.
`chex.config.ts` lists under `plainWords` each word that is ordinary when it stands alone, such as
`code`. The check skips an identifier that is one of those words alone, and still counts a string or
a longer identifier that starts with one. In `apps/server/src/leak/leak-exceptions.ts`, list each
path of a feature's own code under `owned`, and under `names` each other match that is not the
feature, with its reason. Every entry there stays for good, and none waits on a work item.

The connections module owns the core `Connector` interface. The `google` feature module builds
Google's connector, with its tools, its record reads and writes and its Gmail poll, and owns the
`GoogleProvider` interface. The `connector-google` adapter fills that interface with Google's hosts,
its OAuth consent, its setup steps and its scope check, and depends on the `google` module alone.

The connectors module is a core module, though it holds the computer, code, search and images tools.
Its `computer`, `code`, `search` and `image` folders hold their feature's own name, so the
exceptions file lists them under `owned`. The API module imports nothing from the `code` folder: the
composition root passes it the stored files that `files.read` and `files.list` serve, and a cleanup
of a forget that fails throws the log module's `ErasureCleanupError`. The computer feature's own
code holds its name in 4 packages: the computer tools in `modules/connectors`, the computer
procedures in `modules/api`, the image keys in `modules/sandbox`, and the computer contract and live
topic in `libs/contract`.

The images feature's own code holds its name in 3 core packages: the image tools in
`modules/connectors`, the images procedures in `modules/api/src/image`, and the images contract, the
contract's `images` key and the `images` live topic in `libs/contract`. The exceptions file lists
each path under `owned`.

The spend feature's own code holds its name in 3 core packages: the spend contract, the host
contract's spend commands and the `spend` live topic in `libs/contract`; the spend slots of the
feature procedures and the answers of the spend procedures while the feature is off in
`modules/api`; and the wait notice text and the refusal of a worker in `modules/sessions`. A Resume
handler of `modules/api` throws the refusal that the spend module reads, and names nothing of spend.

The mcp feature's own code holds its name in 2 core packages: the MCP and host MCP contracts, the
notice schema, the sign-in state prefix and the `mcp` key and live topic in `libs/contract`, and the
answers of the MCP procedures while the feature is off in `modules/api`. The MCP procedures, the
override files of the definitions, the `tool_changed` inbox note and the `mcp` family of proposals
live in `modules/mcp`, and the root fills the core lists with them.

These ordinary words match a feature ID, but none of them means the code, web search, images, mail
or spend feature. Each one stays, with its reason in the exceptions file:

- `code` for the sign-in and enrolment codes in `libs/contract` and `modules/api`, the OAuth code
  verifier in `modules/credentials`, the OAuth authorization code in `modules/connections`, the code
  check of a policy decision in `modules/log` and `modules/policy`, and the code-made summary of a
  run end in `modules/tasks`;
- `search` for the search mode of the memory view, of memory recall in `modules/memory` and
  `modules/sessions`, and of the note index in `modules/notebook`;
- `images` for the photos the user attaches to a message in `modules/api`, a model that reads images
  in `modules/models`, and a model session rebuilt because the images in its input filled it, in
  `modules/models` and `modules/sessions`.
- `spend` for the stored name of the ledger table in `modules/budgets`, and for the purchase effect
  and the budget counts value in the rule and budget files of `modules/policy`;
- `mail` for the word that shows the model a wake of a connection's mailbox or of an own mailbox, in
  `modules/sessions`.
