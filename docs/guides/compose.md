# Install nixie with Docker Compose

Run the [Compose recipe](../../deploy/compose/) on an x86-64 Linux host. Run impd separately on the
same host and give impd access to `/dev/kvm`. Encrypt the disk that holds nixie's data volume. See
[deployment](../architecture/platform/deployment.md#compose-and-kubernetes) for how the proxy,
server and sandbox host fit together.

1. Copy `deploy/compose/` into your deployment repo. Run the Compose commands below from your copy.

2. In `config.yaml`, set `imp.url` to an address the server container can reach. List the sandbox
   host's addresses in `imp.host_addresses`. If Docker uses network ranges beyond the ones in the
   recipe, add them to `imp.egress_deny`. Set your model profiles and keep `harness: agent-sdk` for
   profiles that use the Agent SDK.

3. Replace the sample persona and review the starter rules before you start nixie. With the recipe's
   `format: 3`, nixie applies the remaining starter rules on the first successful seed. See
   [definitions](../architecture/core/definitions.md#the-definitions-source).

4. Prepare a YAML secrets file with a base64-encoded 32-byte `deployment_key` and the impd token as
   `impd_token`. Put the API key for the supplied chat profile in `model_credentials.anthropic`. If
   you set a different `deployment:` reference in the profile's `credential`, use the name after
   `deployment:` as the key under `model_credentials`.

   If you keep the shipped `images` section, put the OpenAI and Gemini image API keys in
   `connector_credentials.openai-images` and `connector_credentials.gemini-images`, respectively.
   Nixie refuses to start if a configured image profile lacks its referenced key. If you don't want
   image generation, remove `images` from the config.

   Encrypt the secrets file with SOPS for the host's age key and your recovery key. Use the YAML
   inside `stringData.secrets.yaml` in the
   [secrets example](../../deploy/kubernetes/secret.example.yaml) as a guide.

5. Initialise separate restic repositories for the data and the keys. In the shell that runs
   Compose, export the data repository and password as `NIXIE_BACKUP_DATA_REPOSITORY` and
   `NIXIE_BACKUP_DATA_PASSWORD`. Export the key repository and password as
   `NIXIE_BACKUP_KEY_REPOSITORY` and `NIXIE_BACKUP_KEY_PASSWORD`.

   If restic needs backend credentials, export the variables it reads. List the names without values
   under `environment` so Compose passes the variables to `nixie-backup`. If the repositories are on
   disk, mount them into the backup container and use their paths inside the container. See
   [backups](../architecture/platform/backups.md#data-and-key-repositories).

6. Put an HTTPS proxy for your host name in front of the Compose proxy at `127.0.0.1:8080`. If the
   HTTPS proxy needs a different address or port, set `NIXIE_BIND` to a private address or set
   `NIXIE_PORT` before starting Compose. Follow the
   [proxy requirements](../architecture/platform/deployment.md#compose-and-kubernetes).

7. Replace the placeholders with paths to the encrypted secrets file and the host's private age key.
   Run the command to start nixie.

   ```bash
   NIXIE_SECRETS_FILE='<sops_file>' NIXIE_AGE_KEY_FILE='<age_key_file>' docker compose up --wait
   ```

   Expect the setup service to exit successfully and the other enabled services to be running or
   healthy. Open your HTTPS address in a browser without a session. Expect **Enrol this browser**.

8. Print a sign-in code.

   ```bash
   NIXIE_SECRETS_FILE='<sops_file>' NIXIE_AGE_KEY_FILE='<age_key_file>' docker compose run --rm enrol
   ```

   Expect a one-use code and its expiry. Enter the code and a device name, then select **Enrol**.
   Expect the conversation to open.

To change releases, follow the [upgrade and rollback runbook](../runbooks/upgrades.md).
