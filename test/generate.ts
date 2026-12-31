// A small generator for property tests. A fixed seed makes every run check the
// same inputs, so a failure repeats. The failure message shows the input.

import { errorText } from "../shared/error-text.ts";

const RUNS = 500;

/** Characters for a path segment: every class that a pattern or its regular expression could treat in a special way. */
const SEGMENT_CHARACTERS = [
  "abcXYZ",
  " ",
  // Unicode characters, all in the Basic Multilingual Plane.
  "éß日Ж",
  // Newlines: every character that ends a line in JavaScript.
  "\n\r\u2028\u2029",
  // Characters that are special in a regular expression.
  "\\^$.|?*+()[]{}-",
].join("");

/** Makes the random choices for one property. */
export class Random {
  #state: number;

  constructor(seed: number) {
    this.#state = seed;
  }

  /** Returns an integer from `min` through `max`. The algorithm is mulberry32. */
  integer(min: number, max: number): number {
    this.#state = (this.#state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(this.#state ^ (this.#state >>> 15), 1 | this.#state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    const fraction = ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
    return min + Math.floor(fraction * (max - min + 1));
  }

  /** Returns one of the items. */
  pick<T>(items: readonly [T, ...T[]]): T {
    return items[this.integer(0, items.length - 1)] ?? items[0];
  }

  /** Returns a path segment, which is never empty and has no slash. */
  segment(): string {
    return Array.from({ length: this.integer(1, 6) }, () => SEGMENT_CHARACTERS.charAt(this.integer(0, SEGMENT_CHARACTERS.length - 1))).join("");
  }

  /** Returns a list of `min` through `max` path segments. */
  segments(min: number, max: number): string[] {
    return Array.from({ length: this.integer(min, max) }, () => this.segment());
  }
}

/**
 * Runs `check` on many generated inputs. When a check throws, the error shows
 * the input and the seed. The seed can be any integer, as long as it's fixed.
 */
export function forAll<T>(seed: number, generate: (random: Random) => T, check: (input: T) => void): void {
  const random = new Random(seed);
  for (let run = 1; run <= RUNS; run += 1) {
    const input = generate(random);
    try {
      check(input);
    } catch (error) {
      const reason = errorText(error);
      throw new Error(`run ${run} of seed ${seed} failed for ${JSON.stringify(input)}: ${reason}`, { cause: error });
    }
  }
}
