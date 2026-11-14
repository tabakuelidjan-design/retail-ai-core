# Archived develop/compare answers of the real Remax run cr-bffaa93bffef (2026-11-14), kept as NEUTRAL fixtures

- `remax-cr-bffaa93bffef-develop-answer.json`: the four proposals Nordla's model (qwen3-vl-plus) wrote, word for word, BEFORE the use-situation fields existed (no `need`, `visible_cues`, `cable_role`).
- `remax-cr-bffaa93bffef-compare-answer-original.json`: the blind comparison of that run, word for word (it retained the proposal written about a backpack, scored HIGH on relevance, before `brief_fit` existed).
- `remax-cr-bffaa93bffef-reading-by-claude.json`: a READING by Claude of what each archived scene description shows. It exists only so the CODE tests can run the new rules on the real archived text. It is not Nordla's output and not an artistic judgment.

No raw trace, no brain-calls folder, no private data: only the answers' own text.

## Real run cr-1ce3ccd4c444 (2026-11-14, from commit 5011946b), develop step only
- `remax-cr-1ce3ccd4c444-develop-first-answer.json`: the four proposals of the first answer (refused: a shelf read as a device, a smartwatch and a laptop in the scene, a connected-cable false positive, a headline of eleven words).
- `remax-cr-1ce3ccd4c444-develop-whole-answer-repair.json`: the model's repair, a WHOLE new answer (the repair was not a patch at that time); its only refusal was the headline of proposal 3 ("20 000 mAh pour toute la journée": a figure and a duration promise).
