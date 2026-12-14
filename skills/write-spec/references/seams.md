# Pick the seams

A seam is the public boundary where a test observes behavior without reaching
inside. The implementer tests only at the seams that the Spec names, and nobody
confirms them later, so choose conservatively.

- Prefer an existing seam to a new one.
- Use the highest seam that can observe the behavior.
- Name as few seams as you can. One is ideal.
- Follow the repository's own test conventions.

Name each seam in "Testing decisions", with the cases that test it.
