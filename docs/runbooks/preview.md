# Preview recipe

Start a temporary nixie instance to try a change from a pull request. Use invented data and a host
that a test guest can safely access. A guest has the same read access as the account that runs nixie
and can reach the container's network.

## Start a preview

To make a model call with the supplied profile, use a host with a credential broker. Before you
start the preview, set `HTTPS_PROXY` to the broker's proxy and `SSL_CERT_FILE` to its CA bundle. If
your host uses a [model gateway](../architecture/policy/model-gateway.md) to cap the preview's
spend, set `PREVIEW_MODEL_ROUTE` to the route the gateway assigns to the preview.

1. From the [`preview/` folder](../../preview/), start a local preview on the loopback address.

   ```bash
   NIXIE_PREVIEW_BIND=127.0.0.1 NIXIE_PREVIEW_PORT=8080 docker compose up --build --wait
   ```

2. Read the sign-in code and enter it at `http://127.0.0.1:8080`.

   ```bash
   docker compose logs --no-log-prefix enrol
   ```

3. Check `http://127.0.0.1:8080/health/ready` for HTTP 200.

## Check a preview

Use `bun verify` to check a conversation turn or see when the scheduled task runs. See the
[client API](../architecture/channels/api.md) for credentials, request handling and live streams.

## Troubleshoot sign-in through the API

If the browser rejects a sign-in code, run `docker compose run --rm enrol` to get a fresh code. Use
that code to enrol through the API and see the server's response.

```bash
jq -n --arg id "$(uuidgen)" --arg code '<sign_in_code>' \
  '{json: {clientActionID: $id, code: $code, deviceName: "Preview API check", tokenDelivery: "bearer"}}' |
  curl -sS http://127.0.0.1:8080/rpc/sessions/enrol \
    -H 'content-type: application/json' -H 'x-nixie-client: preview-check' -d @- |
  jq 'del(.json.token)'
```

Expect a `sessionID` on success. If you get `ENROLMENT_CODE_INVALID`, check that you copied the
fresh code and used it before it expired.

## Remove the preview

If you no longer need the preview's data, stop it and delete its volumes.

```bash
docker compose down --volumes
```
