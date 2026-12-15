#!/usr/bin/env python3
"""Walk test for the ts-* skill pack. Standard library only.

Usage: python3 check_pack.py <skills-dir>
Checks: names match folders, descriptions fit, every rule R01..R50 has exactly
one home heading in the skill the ledger names, statuses are valid, no em or
en dashes, SKILL.md files stay short. Exits 1 on any failure.
"""
import re
import sys
from pathlib import Path

STATUSES = {"kept", "adapted", "contested", "overridden"}
RULE_IDS = [f"R{n:02d}" for n in range(1, 51)]
DASHES = ("\u2014", "\u2013")
MAX_LINES = 60
MAX_DESC = 1024


def frontmatter(text):
    match = re.match(r"^---\n(.*?)\n---\n", text, re.S)
    if not match:
        return {}
    fields = {}
    for line in match.group(1).splitlines():
        key, _, value = line.partition(":")
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        fields[key.strip()] = value
    return fields


def main(root):
    root = Path(root)
    errors = []
    skills = {p.parent.name: p for p in root.glob("*/SKILL.md")}

    for name, path in sorted(skills.items()):
        text = path.read_text(encoding="utf-8")
        meta = frontmatter(text)
        if meta.get("name") != name:
            errors.append(f"{name}: frontmatter name {meta.get('name')!r} does not match folder")
        desc = meta.get("description", "")
        if not desc or len(desc) > MAX_DESC:
            errors.append(f"{name}: description missing or over {MAX_DESC} chars ({len(desc)})")
        # Count lines as shared/skill-form.ts does, so both checks agree at the limit.
        if len(text.split("\n")) > MAX_LINES:
            errors.append(f"{name}: SKILL.md over {MAX_LINES} lines")

    for path in root.rglob("*"):
        if path.is_file() and path.suffix in {".md", ".py"}:
            body = path.read_text(encoding="utf-8")
            if any(d in body for d in DASHES):
                errors.append(f"{path.relative_to(root)}: contains an em or en dash")

    ledger_path = root / "ts-best-practices" / "references" / "ledger.md"
    homes = {}
    if not ledger_path.exists():
        errors.append("ledger.md missing")
    else:
        for line in ledger_path.read_text(encoding="utf-8").splitlines():
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            if cells and re.fullmatch(r"R\d\d", cells[0]):
                if cells[0] in homes:
                    errors.append(f"ledger: {cells[0]} listed twice")
                homes[cells[0]] = cells
                if len(cells) < 5 or cells[3] not in STATUSES:
                    errors.append(f"ledger: {cells[0]} has a missing or invalid status")
                if cells[2] not in skills:
                    errors.append(f"ledger: {cells[0]} names unknown skill {cells[2]!r}")
        for rid in RULE_IDS:
            if rid not in homes:
                errors.append(f"ledger: {rid} missing")

    found = {}
    for name, path in skills.items():
        # R-FACTORY-006: a skill's rules live in references/rules.md, not in SKILL.md.
        rules = path.parent / "references" / "rules.md"
        if rules.exists():
            for rid in re.findall(r"^### (R\d\d)\b", rules.read_text(encoding="utf-8"), re.M):
                found.setdefault(rid, []).append(name)
    for rid in RULE_IDS:
        where = found.get(rid, [])
        expected = homes.get(rid, [None, None, None])[2]
        if len(where) != 1:
            errors.append(f"{rid}: heading found in {len(where)} skills {where}, expected exactly 1")
        elif where[0] != expected:
            errors.append(f"{rid}: heading is in {where[0]} but ledger says {expected}")

    if errors:
        print("FAIL")
        for e in errors:
            print(" -", e)
        sys.exit(1)
    print(f"OK: {len(skills)} skills, {len(RULE_IDS)} rules, each with one home")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
