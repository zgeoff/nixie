# Spikes

Use a spike to answer a research question for a design. Read the spike's README for the question and
findings. Look there for how to repeat the experiment and what the spike didn't test. Use the
reports for detailed results.

Write the report in `results.md`. Keep raw output in the spike's ignored `runs/` directory. If the
experiment needs credentials, follow its setup instructions.

| Spike                                             | What we looked at                                                                                                                                                                              |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [codex-app-server](codex-app-server/)             | which `codex app-server` methods and events Codex uses in a turn, what usage Codex reports per model call and what tool-call ID it sends, and how app-server compares with `codex exec --json` |
| [connector-account-pick](connector-account-pick/) | whether the model passes the ID of the connector account named in the message                                                                                                                  |
| [desktop-memory](desktop-memory/)                 | memory and CPU use of a virtual desktop when idle or watched, and the smallest imp that can run it                                                                                             |
| [encoder](encoder/)                               | which small local embedding model to ship based on retrieval quality, CPU time, memory and image size                                                                                          |
| [fetch-headless](fetch-headless/)                 | how far headless Chromium gets on challenge-protected pages in Docker with 1 vCPU and 512 MiB                                                                                                  |
| [memory-retrieval](memory-retrieval/)             | how keyword search, BM25 and local embeddings perform on synthetic memory, and retrieval results by setting on one deployment's turns                                                          |
| [paste-spans](paste-spans/)                       | how desktop browsers track pasted spans through edits, and which Android inputs can make pasted text look typed                                                                                |
| [replica-encryption](replica-encryption/)         | whether Litestream can replicate through a host crypt gateway and recover after process outages or without the original database                                                               |
| [voice-calls](voice-calls/)                       | how quickly callers hear an answer through a speech relay and how soon the browser pauses playback, with simulated tools and no access to live tasks                                           |
