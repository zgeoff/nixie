# Preview recipe

Start a temporary nixie instance to try a change from a pull request. Use invented data and a host
that a test guest can safely access. A guest has the same read access as the account that runs nixie
and can reach the container's network.

## Start a preview

For model calls with the supplied profile, use a credential broker that the container can reach.
Before you start the preview, set `HTTPS_PROXY` to the broker's proxy and `SSL_CERT_FILE` to its CA
bundle. If your broker routes model calls through a
[model gateway](../architecture/policy/model-gateway.md), set `PREVIEW_MODEL_ROUTE` to the preview's
lowercase route slug.

1. Give each preview its own Compose project name and use it in every Compose command below. Start
   on `127.0.0.1:8080` from [`preview/`](../../preview/) in the pull request checkout. For a second
   preview on the same host, replace `8080` in `NIXIE_PREVIEW_PORT=8080` with a free port and use
   that port in the second preview's URLs.

   ```bash
   preview_project=nixie-preview-my-check
   NIXIE_PREVIEW_BIND=127.0.0.1 NIXIE_PREVIEW_PORT=8080 docker compose -p "$preview_project" up --build --wait
   ```

2. Read the latest sign-in code from the logs. Enter it at `http://127.0.0.1:8080`.

   ```bash
   docker compose -p "$preview_project" logs --no-log-prefix enrol
   ```

3. Check `http://127.0.0.1:8080/health/ready` for HTTP 200 and `"status":"ready"`.

## Check a preview

To check a conversation turn, send a message in the browser. To see finished `Preview tick` task
runs, open `/tasks/ended`. See the [client API](../architecture/channels/api.md) for credentials,
request handling and live streams.

## Troubleshoot sign-in through the API

If the browser rejects a sign-in code, get a fresh code with
`docker compose -p "$preview_project" run --rm enrol`. Send that code to the API and check the
server's response.

```bash
jq -n --arg id "$(uuidgen)" --arg code '<sign_in_code>' \
  '{json: {clientActionID: $id, code: $code, deviceName: "Preview API check", tokenDelivery: "bearer"}}' |
  curl -sS http://127.0.0.1:8080/rpc/sessions/enrol \
    -H 'content-type: application/json' -H 'x-nixie-client: preview-check' -d @- |
  jq 'del(.json.token)'
```

Expect a `sessionID` on success. If you get `ENROLMENT_CODE_INVALID`, check that you sent an unused
code before it expired.

## Reset the preview

When you reset the preview, you delete its records, memories, conversation and sandboxes. Devices
stay signed in.

1. From `preview/`, reset the preview.

   ```bash
   docker compose -p "$preview_project" exec -T nixie /app/preview/run-preview.sh reset --keep-sessions --yes
   ```

2. Wait for `http://127.0.0.1:8080/health/ready` to return HTTP 200.

## Remove the preview

If you no longer need the preview's data, stop the preview and delete its volumes.

```bash
docker compose -p "$preview_project" down --volumes
```
