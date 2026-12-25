# Cards and answers

When the rules ask, nixie holds the action, shows the user a card and waits. The user approves,
rejects or puts off the card, and can change its words first. An approval takes effect in one
commit, which claims the action, keeps what the user changed, tells the distribution of the answer
and logs the ruling on the approval. An action runs only once that commit stands, so a crash or a
second press never makes one answer count twice.

```mermaid
flowchart LR
  ask[the rules ask] --> card
  card -->|reject, expiry, withdrawal| result
  card -->|"approve, with edits"| claim
  claim --> prepare
  prepare --> apply
  apply --> result["result, with the edits"]
```

A question is the record behind a card. The claim is the commit that takes an approval. `prepare`
and `apply` are the two steps that an operation declares, the first outside the database and the
second in the write that ends the action.

[Features and operations](./features.md) says what a feature declares for its card.
[Actions](actions.md) owns the path around a card. The design of [sends](../design/core/sends.md)
owns the questions that a send raises, and the design of [rules](../design/core/rules.md) owns what
makes nixie ask the user.

## The card the user saw

An answer names the version of the card it was given for, and the kernel draws the card again before
it takes the answer. When the card reads differently now, an answer that lets something run gets
`stale`, so the user never approves words they didn't see. An answer that a send happened gets
`stale` then too. The version covers private words too, though the card shows only that they are
there. An approval that leaves them closed is still refused when they changed.

An answer to a card whose action can no longer do anything is wasted, so a feature keeps such a card
off the page in two places:

- Before a card goes up, an operation's `check` refuses an action that can't work, such as a forget
  of a message that is gone.
- While a card waits, its action names what it acts on in the `uses` of its impact. When that thing
  changes, the feature calls `tx.withdrawQuestions` in the same commit. The cards close, and whoever
  asked hears why.

A forget withdraws each card that names what it erases in `uses` or was drawn from its words, with
no call from the feature. A question about a send that may have gone stays open.

The first answer to commit counts, and any later one hears what became of the action. The page
answers several routine cards with one `kernel.answer` for each, so a stale card holds back no
other. The kernel doesn't know which cards are routine, because another distribution may judge that
differently. The rules put the tap that an answer takes in the ruling's `detail`, and the page reads
it there.

An approval, and an answer that sends something again, carry the impact of the action they let run,
so the rules ask the same tap for them as for the action. Every other answer lets nothing run and
takes no tap.

## What the user changed

The edited input and the list of edits commit with the claim, before `prepare`. An action that then
fails, crashes or is denied for good in its commit still tells whoever asked what the user approved.
An answer that the rules deny and leave the user to give again, such as one that needs a better tap,
takes back its claim. The card stays open, and no edits are kept. An action with a `prepare` is the
exception: its claim commits first, so such a denial in its commit closes the card.

The edits live in the event that holds the edited input, and the kernel adds them to a result as
somebody reads it. No result keeps a copy, so a forget of the input takes the edits everywhere. The
exception is a result that quotes another one, such as the answer's own or a late notice. That
result and the answer's input are both recorded as copies of the action, so a forget of the action
takes them too. A forget during `prepare` cuts the action off.

`apply` reads every edit with its words, and a result names a private edit by its label alone. An
operation can mark its whole result private. A denial or a failure of such an operation can't say
whether this result was private, so it names every edit by its label alone.

## Private words

A feature marks a line of its card private, and every copy of the card or the summary then holds
that line's label alone: the list of questions, a stale answer, activity, its search and a late
notice. The sentence of a card is always shown, so a feature keeps private words out of it.

A line can turn private while its card waits. From then on the kernel goes by the card as it reads
now, and activity still shows the words it kept when the action asked. An error in the code of an
action with a private line can quote the line, so the reason the error gives is private at every
step, from the check of an edited card to the outside service's reply. An action whose card can't be
drawn counts as one with a private line. Once the user edited the card, whoever asked can't read the
reason either, because it can quote what the user typed.

The user opens private words with `kernel.result` and `showPrivate`, and no other operation returns
them. When an answer runs nothing, the answer's own record keeps the private reason for the user to
open. nixie's health says only that a reason is private. Each opening is one event, so a feature can
tell the assistant when the user last read something the assistant kept private. A forgotten action
has no words to open, so nothing is noted. Only the user's own client may open private words.
Marking a line private doesn't guard it from someone at the user's unlocked browser.

The rules never judge private words. When an operation names the arguments that hold content, each
editable private line has to take its edit inside one of them, or the card fails to draw. An
operation that names none keeps its whole input from the rules.

An answer that edits a private line holds the new words in its own input, so `kernel.answer` marks
that input private.

## Telling the distribution

The distribution can pass a hook, `onAnswered`, which hears each approval and rejection of a card
that the rules raised. It runs inside the commit that takes the answer, so nothing it writes is kept
when that commit fails. An approval counts even when the action then fails, because the user said
yes.

The answer never depends on the hook. When the hook throws, a savepoint takes back its writes alone.
A hook that waits on anything outside the database would hold up every other write, so the kernel
runs the write again without it. Either fault shows in nixie's health at once and is marked as not
tried again, because nothing tells the hook of that answer a second time.

## Answers held in a pause

An approval given while the work is paused is kept with its edits and its tap. Once the pause ends,
the kernel draws the card again and asks the rules, giving them the time of the user's answer and
its place in the log. The card opens again when it reads differently by then, when the passkey
behind the tap has ended, or when a deny that changed after the answer matches the action. A
rejection sends nothing, so it counts at once.

A restore from a backup drops every held answer, because the store can't say what happened outside
since the backup. nixie asks again.

## Cards that wait

A feature asks which cards wait by the work they came from, or by one of its own subjects that the
waiting actions would use. It can also ask by a subject in the cause of the action it is running,
even one that another feature owns.

The kernel gives the distribution every open question, with the time a put-off card returns. No
event marks that return, so whatever tells the user of cards looks again at the earliest of those
times.

A closed question names the first subject in the cause of its answer, such as the browser session
that gave it, so a card answered on one device can say so on another.
