# The queue design

Designs for work that nixie has not built yet live in this folder. The owner opens a design when two
or more pieces of work build on the same contract, so the pieces fit together when different people
or agents build them. Work that one piece builds alone needs no design here. When you hold the
Linear issue for such work, read the issue first, then the sections of the design that it links.
With no issue, find the design by area in the table below.

Write a design as code sketches, constraint bullets and a diagram. List the Linear issues that build
on it and the questions still open. Start the design with a `Status` line: `draft` until the owner
approves it, then `agreed`. Give every design in this folder a row in the table.

When the work is built, move the design's lasting facts to
[`docs/architecture/`](../../architecture/), then delete the design and its row in the table. A
built design left here would describe code that has since changed, and a reader could not tell it
from one still to build. When only part is built, move the built part's facts and trim the design to
what is still to build.

<<<<<<< HEAD

| Area            | Designs                                                                             |
| --------------- | ----------------------------------------------------------------------------------- |
| Definitions     | [calendar polls](calendar-polls.md)                                                 |
| The computer    | [the rest of the browser and the shell](computer.md)                                |
| Vault           | [trusted places](trusted-places.md)                                                 |
| Wallet          | [spending inside your limits](spending-inside-your-limits.md)                       |
| Forgetting      | [one way to forget](erasure.md)                                                     |
| Model harnesses | [the turn-input log](turn-input-log.md), [the loop harness](loop-harness/README.md) |
| Devices         | [the camera, the speaker and the microphone](devices.md)                            |
|                 |                                                                                     |     |     |     |     | add511267 |
| Area            | Designs                                                                             |
| --------------- | -------------------------------------------------------------                       |
| Definitions     | [calendar polls](calendar-polls.md)                                                 |
| The computer    | [the rest of the browser and the shell](computer.md)                                |
| Vault           | [trusted places](trusted-places.md)                                                 |
| Wallet          | [spending inside your limits](spending-inside-your-limits.md)                       |
| Forgetting      | [one way to forget](erasure.md)                                                     |
| Model harnesses | [the turn-input log](turn-input-log.md)                                             |
| Devices         | [the camera, the speaker and the microphone](devices.md)                            |
| =======         |
| Area            | Designs                                                                             |
| --------------- | --------------------------------------------------------                            |
| Definitions     | [calendar polls](calendar-polls.md)                                                 |
| The computer    | [the rest of the browser and the shell](computer.md)                                |
| Vault           | [trusted places](trusted-places.md)                                                 |
| Forgetting      | [one way to forget](erasure.md)                                                     |
| Model harnesses | [the turn-input log](turn-input-log.md)                                             |
| Devices         | [the camera, the speaker and the microphone](devices.md)                            |

> > > > > > > origin/main

Work that no design covers, such as the port rules and the voice and typing design sessions, lives
in its Linear issue alone and has no row here. The decision records these designs follow are in
[`docs/decisions/`](../../decisions/).
