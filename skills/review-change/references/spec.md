# The Spec axis

Does the change do what the originating issue asked?

If there is no Spec or issue, say so, report no Spec findings, and stop this
axis.

1. Read the results of the CI checks that ran the change. A check that failed
   or didn't finish means an acceptance criterion is unmet: report it as
   **missing**.
2. Compare the change with the Spec scope: the behavior that the Spec's user
   stories, acceptance criteria, and "Testing decisions" require. Its "Out of
   scope" section is binding.
3. Report each finding as one of these kinds:
   - **missing**: a requirement that the change leaves out or only partly
     meets.
   - **scope-creep**: behavior, a test case, an option, an exit code, or an
     error branch that traces to no user story, acceptance criterion, or
     "Testing decisions" case. The fix is to delete the extra, not to document
     it.
   - **wrong**: a requirement that looks implemented but isn't correct.

For a **missing** or **wrong** finding, quote the Spec line. For a
**scope-creep** finding, quote the line of the diff instead, and say which part
of the Spec scope it falls outside.

For a command that changes state, list every failure window in one finding.
