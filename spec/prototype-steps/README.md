# PROTOTYPE: the spec apply Job as Steps that share declared keys

Throwaway code for [issue #422](https://github.com/NerdIT-Tech/software-factory/issues/422). Never merge this branch.

- `runner.ts`: the Step runner, the order check, and the replacement check.
- `apply-steps.ts`: `specApply` as 14 Steps. `plan-issues` is the one that a config can replace.
- `legacy-jobs.ts`: the original, for comparison.
- `experiments.ts`: run it with `npx tsx spec/prototype-steps/experiments.ts`. `results.txt` holds the output.

The cases in `test/spec.test.ts` pass with no edit. `npm test` fails only the dead-code checks, because of these files.
