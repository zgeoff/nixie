# Search

Search finds the items of a feature by their words and by their meaning. It is one service, and each
feature tells it which words of its own events to index. Both indexes live in memory. Nothing on
disk holds a readable copy of the text, because the log seals it and a forget must be able to take
it back. [0073](../../decisions/0073-search-sits-beside-events.md) gives the reasons.

An encoder is the model that turns a text into a vector, so that texts close in meaning have vectors
close together.

## What a feature finds

A feature finds only subjects of its own event kinds, and a hit names the subject and holds no text.
The feature opens the text itself, on its own reading rules.

The feature also says which subjects are visible, such as those that aren't retired. That test
applies before the limit, so a hidden subject never takes the place of one the caller could see.

## When an item can be found

An event can be found by its words once its transaction commits, and never when it rolls back. Its
vector comes a moment later, from a worker that also runs while nixie is paused. A forget takes the
words and the vector in the commit that erases them. A vector that was still being made for a
forgotten subject is thrown away.

## Starting

Each start replays the log into the word index. The vectors are stored, sealed beside their event,
because making them again takes far longer than loading them. A change of encoder makes every vector
again, because vectors of two encoders can't be compared.

Loading the encoder never holds up a start or a search. Until its vectors are ready, a search
answers by words alone, and the result says so. When the encoder won't load, nixie tries again at
waits that double up to a limit.

## Failures

A failure names the error and never quotes the text, because failures reach the log and the text is
the user's.
