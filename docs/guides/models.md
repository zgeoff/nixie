# Connect a model account

Connect an account once and choose what nixie can send to it. For example, you can let one Google
Gemini account draw pictures and keep recordings off. You can also use two accounts at the same
provider. To get a reply in a conversation, set up a [sandbox host](sandbox-host.md) and allow
conversation on the account you choose.

## Connect a provider

1. In Tinker, open **Model providers**. If the account is there, go to
   [its permissions](#change-what-an-account-can-do).
2. For a text model, get the sign-in details for your provider.

   | Provider      | What to bring                                                             |
   | ------------- | ------------------------------------------------------------------------- |
   | Claude plan   | the token that `claude setup-token` prints on a computer with Claude Code |
   | ChatGPT plan  | a browser to open the address where you enter the code                    |
   | Anthropic API | an API key from the Claude Console                                        |
   | OpenAI API    | an API key from OpenAI's platform settings                                |
   | OpenRouter    | a key from OpenRouter's settings                                          |

   For [pictures](connect-services.md#drawing), [recordings](recordings.md#connect-gemini) or
   [live speech](voice-calls.md#connect-the-speech-service), follow the guide for that use.

3. Press **Connect** and pick the provider. Give the account a name that distinguishes it from
   others, such as **Illustrations**.
4. Complete the sign-in. Use your passkey when prompted.

   - For a ChatGPT plan, press **Get a code**. Keep the setup page open. Open the address in another
     tab or on another device, sign in and enter the code.
   - For a key or token, paste it in the field named for it. If it expires, enter its last day.
     Press **Connect**. Keep the key out of messages because the conversation keeps what you send.

5. Read what each use sends and where. Tick only the uses you want. For a first conversation, tick
   **Allow conversation** and choose a **Conversation model**. Press **Save**.
6. Check **Accounts**. If a step failed, press **Try this step again**. If you left during sign-in,
   open the account to turn on its uses, then [choose its models](#choose-what-runs-on-it).

Track expiry dates yourself. When a transcript opens near the last day you entered for the
conversation account, nixie asks the assistant to warn you. The assistant can miss the warning.

You get separate accounts for a plan and an API key from the same company. On **Spending**, compare
the list prices of requests even when your plan covers them.

## Change what an account can do

In Tinker, open **Model providers** and press the account under **Accounts**. Check what runs on it
and what each use sends. Under **Uses**, you can turn each one on or off by itself.

| What nixie can do                                       | Switch             |
| ------------------------------------------------------- | ------------------ |
| Send messages, attachments and tool results for a reply | **Conversation**   |
| Describe what the assistant is doing during a long turn | **Activity lines** |
| Send call transcripts for written summaries             | **Call summaries** |
| Send prompts and pictures to draw or edit               | **Pictures**       |
| Send a whole audio file to answer a question about it   | **Recordings**     |
| Send microphone audio and context during a call         | **Live speech**    |

When you turn a use off, nixie stops the work that needs it. For example, if you turn off
**Recordings**, **Pictures** stays on. nixie can’t take back data the provider received.

## Choose what runs on it

On **Models**, under **Default models**, choose a model and its account. Press **Save**. Agents use
the new model on their next reply. If the use is off for that account, nixie saves your choice but
waits for you to turn the use on. Choosing a model grants no access.

- Under **Conversation**, choose the model agents use when neither the thread nor the agent has a
  named choice. Call summaries use this same choice when you allow them.
- Under **Working updates**, choose a model to describe what the assistant is doing during a long
  turn. Choose **Off** to skip those requests even if the account has permission.

Choose **Short** or **Long** under **Prompt cache preference**. Each provider decides how long it
can keep a prompt. If you see **Upstream provider**, you can choose one or let the provider pick.

Under **Agent and thread models**, press **Add a model for agents** and pick a model. Keep or edit
the suggested name, describe when to use it and press **Save model**. Choose it in an agent's
settings or [in one thread](threads.md#use-a-model-in-one-thread). The thread's choice takes
priority.

If the provider offers a text model that’s missing, open **Model providers** and press that provider
under **Providers**. Press **Add a model**. Enter the model ID and context window, then press **Save
model**. Each account at that provider can use the entry with its own permissions.

## Replace a key or switch accounts

Use **Replace the API key**, **Replace the token** or **Sign in again** only for the same account.
Check every permitted use before confirming. When the replacement succeeds, nixie closes pending
approvals for the account. Approved work that was waiting uses the new credential.

To change who gets the data or the bill, connect another account. Do the same if nixie can’t confirm
that a sign-in belongs to the original account. Allow the uses you want and change each choice. A
turn that has sent a request stays on its original account. If its permission ended, press
**Interrupt** and send a new message.

Before pressing **Disconnect**, check which choices still use the account. Disconnecting removes it
permanently from nixie. If you no longer need the key, end it at the provider too.

## Check accounts after an upgrade

If you connected the same provider in several places, look for a separate account for each former
use. Check the labels and prices before moving work. For example, to use the account that draws
pictures for recordings too, [choose that account for recordings](recordings.md#connect-gemini)
before disconnecting the other one.

Check **Rules** and **Agents** for warnings about access that needs review. Confirm any missing
permissions you still want, and start any unfinished sign-in again. To go back, restore the
[backup from before the upgrade](../runbooks/backup-and-restore.md#go-back-after-an-upgrade) with
the previous release before resuming work.

## Move model setup to Models

If nixie read a key file for a [supported provider](#connect-a-provider), remove that setup when you
upgrade.

1. Remove `model`, `model_api`, `model_base_url`, `model_credential`, `model_effort` and
   `model_key_path` from `config.yaml` or the Pulumi `settings`. Remove any matching environment
   variables. Remove the model key file mount from Compose or its entry from Pulumi `secretFiles`.
2. Finish the [Compose](compose.md#upgrade) or [Kubernetes](kubernetes.md#upgrade) upgrade.
3. Open "Model providers" in Tinker. If your provider is disconnected,
   [connect it](#connect-a-provider). If the conversation has no model selected,
   [choose one](#choose-what-runs-on-it).
