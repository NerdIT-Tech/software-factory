# PROTOTYPE: the retrospector prompt and its output

Throwaway. Never merge this branch. It answers one question: what do the
retrospector prompt and its output look like?

- `retrospector.md`: the draft prompt.
- `gather.mjs`, `run.sh`, `render.mjs`: gather one issue's evidence, run the
  prompt on Sonnet at high effort with 40 turns and $3, and render the comments.
- `runs/184`: an issue with a difficult history. `runs/317`: a smooth one.
- `runs/184-seeded`: the first issue again, with two synthetic existing
  Improvements (`synthetic-improvements.json`) to test `seenAgain`.

Each run holds the digest, the raw output, the Keep record, and any Improvements.
