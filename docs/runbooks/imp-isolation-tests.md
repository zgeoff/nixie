# Run the imp isolation tests

Run these tests when you change sandbox isolation or need to check it on a real impd. Pick the suite
for the behavior you changed. Check the pass, fail and skip counts. For the fetch suite, also check
which addresses the tests could not verify. For how nixie restricts access, see
[Sandbox access](../architecture/connectors/sandboxes.md#sandbox-access).

## Prepare the test host

1. Use an impd on a host with `/dev/kvm`. Get a host-wide `manage` token for that impd so the tests
   can create and remove imps, secrets and grants.

2. From the repo root, set `NIXIE_IMP_TEST_URL` to the impd's HTTP or HTTPS URL and
   `NIXIE_IMP_TEST_TOKEN` to its token. Export both in the shell that runs the tests. Point the CLI
   at the same host before you build images or remove resources.

   ```bash
   unset IMP_HOST
   export IMP_URL="$NIXIE_IMP_TEST_URL" IMP_TOKEN="$NIXIE_IMP_TEST_TOKEN"
   impz info
   ```

   Expect impd's version and resource counts. Use the same CLI environment in any other shell you
   open for relay setup or cleanup.

3. Before the tests, save the output of `impz ls --json`, `impz secret ls --json` and
   `impz image ls --json`. If other work is creating resources on the host, use a dedicated test
   impd so you can identify any resources left after testing. Give each image you build a name
   unique to this test session.

   Expect an inventory you can compare with the one after testing.

Pass the path to your suite to `bun run test:imp`. The tests connect to impd and bypass the web
mocks.

## Check the imp adapter

1. Export `NIXIE_IMP_TEST_IMAGE` with the name of an image on impd with `sh`, `curl` and GNU `tail`.
   If you need to build an image, export the name you want to give it.

   ```bash
   probe_context=$(mktemp -d)
   printf '%s\n' 'FROM ubuntu:24.04' \
     'RUN apt-get update && apt-get install -y curl' > "$probe_context/Dockerfile"
   impz image build "$probe_context" --name "$NIXIE_IMP_TEST_IMAGE"
   ```

   Expect the image to appear in `impz image ls`. Remove the temporary build context when the build
   finishes.

2. To include the gateway route checks, export `NIXIE_IMP_TEST_UPSTREAM_HOST` as a host name or IPv4
   address that impd can reach on the test machine. For a free port, leave
   `NIXIE_IMP_TEST_UPSTREAM_PORT` unset or set it to `0`. If impd cannot reach the test machine, use
   the first three steps of the [relay setup](#check-codex-through-the-gateway) with local port
   `18081`. Get the relay's IP from `impz ls --json`. Export `NIXIE_IMP_TEST_UPSTREAM_HOST` with
   that IP and `NIXIE_IMP_TEST_UPSTREAM_PORT` with `18081`.

   Expect the relay's forwarder and proxy to stay running if you use a relay.

3. Run the adapter suite.

   ```bash
   bun run test:imp adapters/sandbox-imp/src/sandbox/build-imp-port.imp.test.ts
   ```

   Expect `0 fail` and zero skips with the upstream host set. To skip the two route checks, unset
   `NIXIE_IMP_TEST_UPSTREAM_HOST`. The basic checks then need broker access to the model host.

## Check the fetch sandbox

1. Choose a test image name for `NIXIE_IMP_TEST_FETCH_IMAGE` and build the image.

   ```bash
   impz image build . --file guests/fetch/Dockerfile --name "$NIXIE_IMP_TEST_FETCH_IMAGE"
   ```

   Expect the image to appear in `impz image ls`.

2. Set `NIXIE_IMP_TEST_HOST_ADDRESSES` to the impd host's addresses, separated by spaces or commas.
   If impd uses `IMP_EGRESS_DENY`, set `NIXIE_IMP_TEST_EGRESS_DENY` to the same list. Export the
   addresses, image name and deny list you set before running the suite.

   ```bash
   bun run test:imp apps/server/src/part/start-web-fetch.imp.test.ts
   ```

   Expect `0 fail` and zero skips. Check for `no listener proof` even if the tests pass. For an
   address named in that output, make a listener reachable from the test machine on the port the
   probe reports, then rerun the suite. For IPv6, use a test machine with routable IPv6. Expect the
   warning to clear when the test machine connects to the listener.

## Check the computer sandbox

1. Choose a test image name for `NIXIE_IMP_TEST_COMPUTER_IMAGE` and build the image.

   ```bash
   impz image build . --file guests/computer/Dockerfile --name "$NIXIE_IMP_TEST_COMPUTER_IMAGE"
   ```

   Expect the image to appear in `impz image ls`.

2. Export the image name. Set and export the host addresses and optional deny list as for the
   [fetch sandbox](#check-the-fetch-sandbox), then run the computer suite.

   ```bash
   bun run test:imp apps/server/src/part/start-computer-part.imp.test.ts
   ```

   Expect `0 fail` and one skip for the paste test with characters outside ASCII.

## Check the Codex image

1. Choose a test image name for `NIXIE_IMP_TEST_CODEX_IMAGE` and build it.

   ```bash
   impz image build . --file guests/codex/Dockerfile --name "$NIXIE_IMP_TEST_CODEX_IMAGE"
   ```

   Expect the image to appear in `impz image ls`.

2. Export the image name and run the smoke test.

   ```bash
   bun run test:imp apps/server/src/part/list-image-needs.imp.test.ts
   ```

   Expect the pinned Codex CLI check to pass with zero skips.

## Check Codex through the gateway

Use a relay so the broker on impd can reach the gateway's loopback listener. The suite starts the
gateway on the test machine and uses scripted model replies. See the
[model gateway](../architecture/policy/model-gateway.md) for how model routes work.

1. After you build the [Codex image](#check-the-codex-image), set `relay_name` to a unique relay
   name. Check that local TCP port `18081` is free. Export
   `NIXIE_IMP_TEST_CODEX_GATEWAY_PORT=18081`.

   ```bash
   impz new --image "$NIXIE_IMP_TEST_CODEX_IMAGE" --policy none "$relay_name"
   ```

   Expect the relay to boot on that image.

2. In a shell with the relay name, gateway port and CLI environment set, start the reverse forward.
   Leave it running.

   ```bash
   impz proxy "$relay_name" --reverse "18080:$NIXIE_IMP_TEST_CODEX_GATEWAY_PORT"
   ```

   Expect a forwarding line from the relay's port `18080` to the gateway port.

3. Copy the forwarder into the imp. Start it in another shell with the relay name and CLI
   environment set. Leave it running.

   ```bash
   impz cp apps/server/src/test-utils/relay-forward.ts "$relay_name:/tmp/relay-forward.ts"
   impz exec "$relay_name" -- bun /tmp/relay-forward.ts 18081 18080
   ```

   Expect the process to stay running with a listener on port `18081`.

4. Get the relay's IP from `impz ls --json`. Export `NIXIE_IMP_TEST_CODEX_RELAY` as
   `http://<relay_ip>:18081`. Run the gateway suite.

   ```bash
   bun run test:imp apps/server/src/sandbox/create-sandbox-adapter.imp.test.ts
   ```

   Expect `0 fail` and zero skips.

## Check a ChatGPT plan login

1. After you build the [Codex image](#check-the-codex-image) and export its name, follow the
   [plan login runbook](chatgpt-plan-login.md) to sign in and check the plan route's status.

   Expect `GET /chatgpt-logins` to report the route as `active`.

2. Export the gateway settings for the test.

   | Variable                                  | Value                                                |
   | ----------------------------------------- | ---------------------------------------------------- |
   | `NIXIE_IMP_TEST_CODEX_PLAN_GATEWAY`       | Model listener URL reachable from impd's broker      |
   | `NIXIE_IMP_TEST_CODEX_PLAN_CONTROL`       | Control listener URL reachable from the test machine |
   | `NIXIE_IMP_TEST_CODEX_PLAN_CONTROL_TOKEN` | Control listener token                               |
   | `NIXIE_IMP_TEST_CODEX_PLAN_ROUTE_KEY`     | Plan route key                                       |

   The route ID and model both default to `gpt-6-luna`. Export `NIXIE_IMP_TEST_CODEX_PLAN_ROUTE` for
   a different route ID and `NIXIE_IMP_TEST_CODEX_PLAN_MODEL` for a different model.

3. If you intend to spend the account's plan allowance, run the tests.

   ```bash
   bun run test:imp apps/server/src/spend/create-spend-inputs.imp.test.ts
   ```

   Expect `0 fail` and zero skips.

## Check the loop harness

The suite boots a test build whose conversation and task roles run on a loop profile, on your impd.
Each model request leaves the loop guest in an imp and goes through impd's broker, which adds the
key. A relay then sends it to a scripted model on the test machine. The suite holds the key in impd
only, and never writes it into nixie's secrets file.

1. Write a sandbox manifest for the suite from a published nixie image. Use an image built from a
   commit that holds the loop guest change you want to check.

   ```bash
   docker run --rm --network none --read-only --entrypoint nixie <nixie_image> sandbox-manifest |
     jq 'map_values(.ref)' > loop-manifest.json
   ```

   Expect a JSON object with a `loop`, a `conversation` and a `fetch` key, each a reference pinned
   by `@sha256`. Export `NIXIE_IMP_TEST_LOOP_MANIFEST` with the file's path. The first test pulls
   each image into impd, which can take a minute.

2. Start a relay as steps 1 to 3 of
   [Check Codex through the gateway](#check-codex-through-the-gateway) say, with 2 changes. Use any
   image with `bun` for the relay. Pick a free local TCP port for the scripted model, such as
   `18091`, export it as `NIXIE_IMP_TEST_LOOP_MODEL_PORT`, and use it in place of the gateway port
   in the reverse forward.

   Expect the forwarder to stay running with a listener on port `18081`.

3. Get the relay's IP from `impz ls --json`. Export `NIXIE_IMP_TEST_LOOP_RELAY` as
   `http://<relay_ip>:18081`. Run the suite.

   ```bash
   bun run test:imp apps/server/src/sandbox/build-loop-settings.imp.test.ts
   ```

   Expect `3 pass`, `0 fail` and zero skips. The lane builds nixie's test bundle before the tests
   start. A skipped test has not passed: when a test skips, check that the shell that runs the suite
   sets all 5 variables.

| Test                                         | What a pass shows                                                                                                                                       |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A conversation turn with a tool call         | The guest's 2 requests reached the model with the key that impd added, nixie kept the reply, and each `model.message` record holds its request's usage. |
| A started task that ends                     | The task's report ended its task run when its turn ended, the task closed, and the report woke the conversation.                                        |
| A guest killed between a send and its answer | nixie ended the request as `failed:guest`, sent the same input again in the next step, and ran the tool call once.                                      |

Each test also checks that no record holds the key.

### Run the live rows by hand

Run a live row to check the loop harness against a real model API with a real credential. Each live
row spends from the credential's account, so CI never runs one. Start the [preview](preview.md),
which is a test build, with a loop profile for the credential kind you check added to
`preview/config.yaml`. The preview runs each guest on its test sandbox, not in an imp.

| Credential kind   | `api`                | `base_url`                  | `plan_login` | Header that carries the credential                                                            |
| ----------------- | -------------------- | --------------------------- | ------------ | --------------------------------------------------------------------------------------------- |
| Anthropic API key | `anthropic-messages` | `https://api.anthropic.com` | `false`      | `x-api-key`                                                                                   |
| Claude plan       | `anthropic-messages` | `https://api.anthropic.com` | `true`       | `authorization`, as a bearer token                                                            |
| OpenAI API key    | `openai-responses`   | `https://api.openai.com/v1` | `false`      | `authorization`, as a bearer token                                                            |
| ChatGPT plan      | `openai-responses`   | `https://chatgpt.com`       | `true`       | the model gateway's plan route, which the [plan login runbook](chatgpt-plan-login.md) sets up |

Add the loop profile beside the `preview` profile, and keep the `preview` profile. The loop harness
serves no checker role and no call role, and a role you leave unset runs on the conversation's
profile, so set those 2 roles to `preview`:

```yaml
models:
  profiles:
    # the preview profile stays here as it is
    loop:
      harness: loop
      api: anthropic-messages
      base_url: https://api.anthropic.com
      plan_login: false
      credential: deployment:broker
      model: <model>
      effort: low
      context_window: <context_window>
      prices: <prices>
  roles:
    conversation: loop
    task: loop
    checker: preview
    call: preview
```

Take `api`, `base_url` and `plan_login` from the credential kind's row. Set `model` to a model the
account serves, `context_window` to that model's window, and `prices` to its list prices, in the
shape of the `preview` profile's. For the ChatGPT plan row, set up the model gateway and a
`spendStop` section in `preview/config.yaml` first, as the
[plan login runbook](chatgpt-plan-login.md) says. Then set `credential` to `deployment:<route>`, and
remove `prices` from both profiles, because the nixie server refuses a profile with prices when
`spendStop` is set.

Send one message that needs a tool, and one that starts a task.

Read the result in the conversation's and the task's records. Expect a `model.message` record for
each request, with nonzero input and output tokens in its usage, and a `model.reply` record with
`isKept: true` at the end of each turn. For the task, expect a `task.run_ended` record with the
cause `reported`, then a `task.closed` record.

## Clean up after testing

1. If you started a relay, stop the forwarder and proxy with Ctrl-C in their shells.

   Expect both commands to exit.

2. Compare `impz ls --json` and `impz secret ls --json` with your starting inventory. The tests
   register cleanup for their imps and secrets. After an interruption or failed cleanup, verify
   which resources remain from this test session before you remove anything. The tests use
   `nixie-<id>` for imps and `nixie-test-<id>` for secrets, except the loop harness suite, which
   names its secrets `nixie-model-<hash>`, as nixie names a key that impd holds.

   Expect the inventories to differ only by resources you can attribute to this test session.

3. If a test imp or your relay remains, run `impz rm` with its exact name. If an interrupted plan
   test left a gateway registration for that imp, send `DELETE /sandboxes/<sandbox_id>` to the
   control listener with the control token. Use the imp name from the inventory as `<sandbox_id>`.

   Expect the named imps to disappear from `impz ls`. If you sent the gateway request, expect HTTP
   `204`.

4. If a test secret remains, run `impz secret rm` with its exact name. If you built an image for
   this test session, run `impz image rm` with its exact name after removing the imps that use it.

   Expect the named secrets and images to disappear from `impz secret ls` and `impz image ls`.
