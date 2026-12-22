# Glossary

Look up what cleared, erased, forgotten and fresh each do to the user's messages. Only a forget
takes the words of a message away.

| Term      | What happens to the user's messages                                                                                                                                                                                                                                                                                 |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cleared   | Every message stays. nixie drops the transcript that the model reads, and the next turn opens a new one. After a fresh start, the new transcript holds nothing from before. After any other clear, such as the one a forget causes, nixie rebuilds it from the records that are left.                               |
| Erased    | The words are gone from the store, because nixie destroyed the key that opens them. The [event log](architecture/event-log.md) keeps that the message existed, and when.                                                                                                                                            |
| Forgotten | The user forgot the message, so nixie erased its words and the records that copied them. The page keeps the message's place, author and time. Text that the model wrote about it can stay, as [decision 0072](decisions/0072-forget-is-narrow.md) says, and so can [older backups](runbooks/backup-and-restore.md). |
| Fresh     | Every message stays on the page, and the assistant can still look it up. The user pressed "Start fresh", so the assistant's next turn knows nothing of what came before, apart from its memories.                                                                                                                   |
