# Run the imp isolation tests

Run these tests when you change sandbox isolation or need to check it on a real impd. Pick the suite
for the behavior you changed. Check the pass, fail and skip counts. For the fetch suite, also check
for addresses the tests could not verify. For how nixie restricts access, see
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
   impd so you can identify any resources the tests left. Use names unique to this session for any
   images you build.

   Expect an inventory you can compare with the one after testing.

Run `bun run test:imp` with the path for your suite so the tests connect to impd without the web
mocks.

## Check the imp adapter

1. Export `NIXIE_IMP_TEST_IMAGE` with the name of an image on impd with `sh`, `curl` and GNU `tail`.
   If you need to build one, export the name you want the build to create.

   ```bash
   probe_context=$(mktemp -d)
   printf '%s\n' 'FROM ubuntu:24.04' \
     'RUN apt-get update && apt-get install -y curl' > "$probe_context/Dockerfile"
   impz image build "$probe_context" --name "$NIXIE_IMP_TEST_IMAGE"
   ```

   Expect the image to appear in `impz image ls`. Remove the temporary build context when the build
   finishes.

2. To include the gateway route checks, export `NIXIE_IMP_TEST_UPSTREAM_HOST` as a host name or IPv4
   address that impd can reach on the test machine. The tests start their own listener on a free
   port unless you set `NIXIE_IMP_TEST_UPSTREAM_PORT`. If impd cannot reach the test machine, use
   the first three steps of the [relay setup](#check-codex-through-the-gateway) with local port
   `18081`. Get the relay's IP from `impz ls --json`. Export `NIXIE_IMP_TEST_UPSTREAM_HOST` with
   that IP and `NIXIE_IMP_TEST_UPSTREAM_PORT` with `18081`.

   Expect the relay's forwarder and proxy to stay running if you use a relay.

3. Run the adapter suite.

   ```bash
   bun run test:imp adapters/sandbox-imp/src/sandbox/build-imp-port.imp.test.ts
   ```

   Expect `0 fail`. If you leave `NIXIE_IMP_TEST_UPSTREAM_HOST` unset or empty, expect two skips.
   Otherwise, expect zero skips. If you leave it unset, the broker must reach the model host for the
   basic checks.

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
   probe reports, then rerun. For an IPv6 address, use a test machine with routable IPv6. Expect the
   warning for that address to disappear.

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

1. With the [Codex image](#check-the-codex-image) built, set `relay_name` to a unique name for the
   relay. Choose a free local port and export it as `NIXIE_IMP_TEST_CODEX_GATEWAY_PORT`.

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

1. With the [Codex image](#check-the-codex-image) built and exported, follow the
   [plan login runbook](chatgpt-plan-login.md) to prepare a route and read its status.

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

3. Run the tests if you intend to spend the account's plan allowance.

   ```bash
   bun run test:imp apps/server/src/spend/create-spend-inputs.imp.test.ts
   ```

   Expect `0 fail` and zero skips.

## Clean up after testing

1. If you started a relay, stop the forwarder and proxy with Ctrl-C in their shells.

   Expect both commands to exit.

2. Compare `impz ls --json` and `impz secret ls --json` with your starting inventory. The tests
   register cleanup for their imps and secrets. After an interruption or failed cleanup, verify what
   this test session left before removing anything. The tests use `nixie-<id>` for imps and
   `nixie-test-<id>` for secrets.

   Expect the inventory to match apart from the resources you can attribute to this test session.

3. If a test imp or your relay remains, run `impz rm` with its exact name. If an interrupted plan
   test left a gateway registration for that imp, send `DELETE /sandboxes/<sandbox_id>` to the
   control listener with the control token. Use the imp name from the inventory as `<sandbox_id>`.

   Expect the named imps to disappear from `impz ls`. If you sent the gateway request, expect HTTP
   `204`.

4. If a test secret remains, run `impz secret rm` with its exact name. If you built an image for
   this test session, run `impz image rm` with its exact name after removing the imps that use it.

   Expect the named secrets and images to disappear from `impz secret ls` and `impz image ls`.
