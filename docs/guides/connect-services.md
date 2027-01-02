# Connect outside services

Some features of nixie need something from outside before they work, such as a key, a phone number
or a machine. Find the feature in the table, open its page in Tinker, and follow its guide. A
feature that isn't here works as soon as the assistant does.

In Tinker, type a page or group name in "Find a setting or service". You can combine words. For
example, type `connections mail` to find "Mailbox settings" under "Connections".

You can also ask the assistant to set up a connection. Check the destination and use before
approving. For a [model account](models.md) that signs in with a pairing code, the assistant can
tell you the short-lived code. The code can appear in the log.

## Before you connect anything

- Give nixie an HTTPS address, unless you only open it on its own host at `localhost`. Passkeys, the
  microphone and notices work on no other address. To set one up, follow your install guide, for
  [Compose](compose.md#put-a-proxy-in-front) or [Kubernetes](kubernetes.md#install).
- Add a passkey on the "Passkeys" page. Most pages below ask for it when you save a key. To add your
  first one, run `nixie enrol-code` on the host and type the code.

## What each feature needs

| Feature                                 | Page in nixie      | What you bring                                  | Steps                                                |
| --------------------------------------- | ------------------ | ----------------------------------------------- | ---------------------------------------------------- |
| The assistant itself                    | "Model providers"  | a sandbox host, then a plan or an API key       | [Sandbox host](sandbox-host.md), [models](models.md) |
| Gmail, Calendar, Drive, Docs and Sheets | "Google"           | a Google client of your own                     | [Google](#google)                                    |
| A mailbox for the assistant             | "Mailbox settings" | a Fastmail account that only nixie uses         | on the page itself                                   |
| Texts                                   | "Texts"            | a phone number at Twilio                        | [Texts](texts.md)                                    |
| Calls                                   | "Call settings"    | an API key from xAI                             | [Voice calls](voice-calls.md)                        |
| Questions about a recording             | "Recordings"       | an API key from Google Gemini                   | [Recordings](recordings.md)                          |
| Web search                              | "Web search"       | an API key from Kagi                            | [Web search](#web-search)                            |
| Drawing                                 | "Drawing settings" | an API key from OpenAI, Google Gemini or Venice | [Drawing](#drawing)                                  |
| Notices on your phone or computer       | "Notices"          | permission in each browser                      | [Notices](notices.md)                                |
| A wall screen                           | "Screens"          | a tablet or a monitor with a browser            | [Wall screen](wall-screen.md)                        |
| Card payments                           | "Vault"            | a card and the assistant's computer             | [Pay with a card](wallet.md)                         |
| Coding sessions                         | "Coding service"   | an atc gateway                                  | [Coding service](coding-service.md)                  |
| Tools of another server                 | "Servers"          | an MCP server that can sign nixie in            | [Tool servers](tool-servers.md)                      |
| Challenges on web pages                 | none               | an API key from CapSolver                       | [Challenges](#challenges-on-web-pages)               |

## Google

Follow the setup steps on nixie's "Google" page. In your Google Cloud project, enable the Google
Docs API to edit Docs. Enable the Google Sheets API to read or edit spreadsheet ranges.

After you connect an account, open "Account details" to check its permissions.

To replace the secret, press "Change client". Your accounts stay connected if the client ID stays
the same.

When you connect a new Gmail account, nixie starts checking for new mail from its first successful
poll. If a message arrives between sign-in and that poll, nixie may miss it when checking waits for
new mail. You can still find the message in Gmail.

If you connected your account before nixie added Docs and Sheets support, press "Sign in again" once
on nixie's "Google" page. Use your passkey to approve the start of sign-in. Finish signing in on
Google's page so nixie can use your existing Drive permission with the Docs and Sheets APIs.

When Google ends an account's sign-in, every page shows a line that opens "Google", and a browser
with [notices](notices.md) on gets a notice. Press "Sign in again" for that account.

## Web search

When the assistant has a page's address, it can open the page without a key. To search the web, it
needs a key from Kagi, and Kagi charges for each search.

1. In your Kagi account, open the [API page](https://kagi.com/api).
2. Add credit.
3. Make an API key. Kagi shows it once, so copy it now.
4. On nixie's "Web search" page, press "Add a key". Paste it in and press "Save the key".

Look for "Key fingerprint" and a short mark that identifies the key. The assistant has its search
tool from the next turn. To change keys, press "Replace the key".

## Drawing

1. Open **Model providers** in Tinker. Look under **Accounts** for your OpenAI API, Google Gemini or
   Venice account. A ChatGPT plan doesn’t include the OpenAI API.
2. If the account is missing, press **Connect** and pick the provider. Name the account, paste the
   API key and press **Connect**.
3. Check what nixie sends to the provider for pictures, then tick **Allow pictures** and press
   **Save**. For an account you already had, open it and turn on **Pictures**.
4. Open **Drawing settings**. To use a model on the list, press **Edit** beside it, choose the
   account and press **Save**. For a different model, press **Add model**, choose the account, find
   the model and press **Add**. Some models only draw from words or only edit. Check **Generate**
   and **Edit** beside the model.
5. To draw with a model by default, open its actions menu and press **Make it the default**.

Check the estimated price beside the model. If nixie can’t refresh the catalogue, check the warning
on the account before relying on a price. **Price unknown** means nixie has no estimate. If you stop
pictures, [recordings](recordings.md) can still use the account with your permission.

## Challenges on web pages

Some sites ask a visitor to prove that they are a person. nixie then asks you to take over the
computer. To have a service solve these challenges, connect CapSolver, which charges for each one.

1. Register at the [CapSolver dashboard](https://dashboard.capsolver.com).
2. Add credit.
3. Copy the API key from the dashboard's home page.
4. Save the key in a secret file, such as `secrets/captcha-key` for Compose.
5. Set both keys in `config.yaml`, because nixie refuses to start with only one of them:

   ```yaml
   captcha_solver: capsolver
   captcha_solver_key_path: /run/secrets/captcha-key
   ```

   On Kubernetes, put `captcha_solver` in `settings`, and the key's text in `secretFiles` as
   `captcha_solver_key_path`, as the [Kubernetes guide](kubernetes.md#install) says.

6. Start nixie again, as [Change a setting or a secret](compose.md#change-a-setting-or-a-secret)
   says. On Kubernetes, run `pulumi up`.
