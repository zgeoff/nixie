Read the user's messages on the conversation's thread with `log.read`, passing `thread` as
`conversation`. Pass the first time of the `since` block as `from` and the second as `to`. Call
`log.read` again with `next` as `after` until `next` is null.

Then save each fact worth remembering. Make one `memory.remember` call for each memory:

- Pass the `eventID` of the message from `log.read` in `eventIDs`, so the user can check the memory
  against the message it came from.
- Cite entries whose `role` is `owner` when the memory is about the user. A memory that cites any
  other role is marked as coming from outside.
- When a memory item already holds the fact and needs a change, call `memory.edit` on it in place of
  saving a new item.

Leave a message alone when it holds nothing worth remembering.
