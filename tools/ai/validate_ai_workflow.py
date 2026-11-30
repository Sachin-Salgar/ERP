#!/usr/bin/env python3
"""Validate the repository-aware AI workflow contract without an LLM."""

from __future__ import annotations

import argparse
import re
from datetime import date
from pathlib import Path

ADR_STATUSES = {"Proposed", "Approved", "Superseded", "Deprecated"}
ADR_METADATA_PATTERN = re.compile(
    r"^\s*(?:[-*]\s*)?\*{0,2}(Date|Status|Scope)\*{0,2}:?\*{0,2}\s*(.*?)\s*$"
)

REQUIRED_FILES = [
    "AGENTS.md",
    ".github/copilot-instructions.md",
    ".github/instructions/ai-workflow.instructions.md",
    ".github/instructions/docs-authority.instructions.md",
    ".github/skills/erp-feature-development/SKILL.md",
    ".github/skills/investigate/SKILL.md",
    ".github/skills/implement-feature/SKILL.md",
    ".github/skills/review-change/SKILL.md",
    ".github/skills/refresh-repository-context/SKILL.md",
    ".github/skills/architecture-change/SKILL.md",
    ".ai/README.md",
    ".ai/authority.md",
    ".ai/repository-map.md",
    ".ai/workflows/ai-system.md",
    ".ai/workflows/feature-development.md",
    ".ai/workflows/repository-maintenance.md",
    "tools/ai/repository_scanner.py",
    "tools/ai/validate_ai_workflow.py",
    "docs/README.md",
    "docs/00-overview/02-governance.md",
    "docs/10-adr/README.md",
]

REQUIRED_PHRASES = {
    "AGENTS.md": ["authoritative source of truth", "STOP and ask", "Completion rule"],
    ".github/copilot-instructions.md": ["automatically supplied", "authoritative source of truth", "STOP and ask", "Do NOT read the entire repository"],
    ".github/instructions/ai-workflow.instructions.md": ["deterministic", "fail closed", "Do not create mechanisms that require the user to manually tell Copilot which AI files to read"],
    ".github/skills/erp-feature-development/SKILL.md": ["authoritative", "Anti-hallucination rules", "validation"],
    ".ai/authority.md": ["Authority hierarchy", "Missing decision", "Contradictory documents"],
    ".ai/workflows/feature-development.md": ["Phase 1 — Discover", "Phase 5 — Validate", "Phase 7 — Report", "Clear feature request"],
    ".ai/workflows/repository-maintenance.md": ["deterministic", "generated inventory", "actual relevant files"],
    ".ai/workflows/ai-system.md": ["docs/", "deterministic repository facts", "stop and ask"],
    "tools/ai/repository_scanner.py": ["does not use an LLM", "not architectural authority", "ai-context.md"],
}

MANUAL_SKILLS = {
    ".github/skills/investigate/SKILL.md": "investigate",
    ".github/skills/implement-feature/SKILL.md": "implement-feature",
    ".github/skills/review-change/SKILL.md": "review-change",
    ".github/skills/refresh-repository-context/SKILL.md": "refresh-repository-context",
    ".github/skills/architecture-change/SKILL.md": "architecture-change",
}

def validate_adr_index(adr_dir: Path, index_path: Path) -> list[str]:
    """Validate the ADR index, linked files, and canonical metadata consistency."""
    if not adr_dir.is_dir():
        return [f"Missing ADR directory: {adr_dir}"]
    if not index_path.is_file():
        return [f"Missing ADR index: {index_path}"]

    errors: list[str] = []
    entries: dict[str, dict[str, str]] = {}
    for line_number, line in enumerate(index_path.read_text(encoding="utf-8").splitlines(), 1):
        link_match = re.search(r"\[(\d{4})\]\(([^)]+)\)", line)
        if not link_match:
            continue

        adr_id, link = link_match.groups()
        cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
        if len(cells) != 5:
            errors.append(f"ADR index line {line_number}: expected five table columns for ADR-{adr_id}")
            continue
        if adr_id in entries:
            errors.append(f"ADR-{adr_id}: duplicate index entry")
            continue

        entries[adr_id] = {
            "link": link,
            "title": cells[1],
            "status": cells[2],
            "date": cells[3],
            "scope": cells[4],
        }

    files: dict[str, Path] = {}
    for path in adr_dir.iterdir():
        match = re.fullmatch(r"(\d{4})-.+\.md", path.name)
        if path.is_file() and match:
            adr_id = match.group(1)
            if adr_id in files:
                errors.append(f"ADR-{adr_id}: multiple ADR files use the same identifier")
            files[adr_id] = path

    for adr_id, entry in entries.items():
        link = entry["link"]
        if not link.startswith("./") or "\\" in link or ".." in link.split("/"):
            errors.append(f"ADR-{adr_id}: index link must be a local path within the ADR directory")
            continue
        linked_path = (adr_dir / link[2:]).resolve()
        if linked_path.parent != adr_dir.resolve() or not linked_path.is_file():
            errors.append(f"ADR-{adr_id}: index link does not resolve to a local ADR file: {link}")
            continue
        if linked_path.name[:4] != adr_id:
            errors.append(f"ADR-{adr_id}: index link points to a different ADR identifier")

        adr_path = files.get(adr_id)
        if adr_path is None:
            errors.append(f"ADR-{adr_id}: indexed file is missing from the ADR directory")
            continue
        if adr_path.resolve() != linked_path:
            errors.append(f"ADR-{adr_id}: index link does not point to the canonical ADR file")

        lines = adr_path.read_text(encoding="utf-8").splitlines()
        title_match = re.fullmatch(r"# ADR-(\d{4}):\s*(.+)", lines[0].strip()) if lines else None
        if not title_match or title_match.group(1) != adr_id:
            errors.append(f"ADR-{adr_id}: first heading must identify the ADR")
        elif title_match.group(2).strip() != entry["title"]:
            errors.append(f"ADR-{adr_id}: index title does not match the ADR heading")

        metadata: dict[str, str] = {}
        for line in lines[:15]:
            match = ADR_METADATA_PATTERN.match(line)
            if not match:
                continue
            field, value = match.groups()
            if field in metadata:
                errors.append(f"ADR-{adr_id}: duplicate {field} metadata")
            metadata[field] = value.strip()

        for field in ("Date", "Status", "Scope"):
            if not metadata.get(field):
                errors.append(f"ADR-{adr_id}: missing {field} metadata")
        if entry["status"] not in ADR_STATUSES:
            errors.append(f"ADR-{adr_id}: noncanonical index status {entry['status']!r}")
        if metadata.get("Status") not in ADR_STATUSES:
            errors.append(f"ADR-{adr_id}: noncanonical file status {metadata.get('Status')!r}")
        elif metadata["Status"] != entry["status"]:
            errors.append(
                f"ADR-{adr_id}: index status {entry['status']!r} does not match file status {metadata['Status']!r}"
            )

        for source, value in (("index", entry["date"]), ("file", metadata.get("Date", ""))):
            try:
                if date.fromisoformat(value).isoformat() != value:
                    raise ValueError
            except ValueError:
                errors.append(f"ADR-{adr_id}: invalid {source} date {value!r}; expected YYYY-MM-DD")
        if metadata.get("Date") and metadata["Date"] != entry["date"]:
            errors.append(
                f"ADR-{adr_id}: index date {entry['date']!r} does not match file date {metadata['Date']!r}"
            )
        if not entry["scope"] or not entry["scope"].strip():
            errors.append(f"ADR-{adr_id}: missing scope in the index")

    for adr_id in sorted(files.keys() - entries.keys()):
        errors.append(f"ADR-{adr_id}: ADR file is not indexed")

    for adr_id in sorted(entries.keys() - files.keys()):
        errors.append(f"ADR-{adr_id}: index entry has no matching ADR file")

    return errors


def normalize(text: str) -> str:
    """Normalize text for contract checks without changing repository files."""
    return " ".join(text.casefold().split())


def contains_phrase(text: str, phrase: str) -> bool:
    """Check contract phrases case-insensitively and across whitespace/newlines."""
    return normalize(phrase) in normalize(text)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", default=".")
    args = parser.parse_args()
    root = Path(args.root).resolve()
    failures: list[str] = []

    for relative in REQUIRED_FILES:
        if not (root / relative).is_file():
            failures.append(f"Missing required file: {relative}")

    for relative, phrases in REQUIRED_PHRASES.items():
        path = root / relative
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        for phrase in phrases:
            if not contains_phrase(text, phrase):
                failures.append(f"Missing required phrase in {relative}: {phrase}")

    for relative, skill_name in MANUAL_SKILLS.items():
        path = root / relative
        if not path.is_file():
            continue
        text = path.read_text(encoding="utf-8", errors="replace")
        if not text.startswith("---\n"):
            failures.append(f"Skill is missing SKILL.md frontmatter: {relative}")
        for phrase in (f"name: {skill_name}", "description:", "disable-model-invocation: true"):
            if not contains_phrase(text, phrase):
                failures.append(f"Skill is missing required frontmatter in {relative}: {phrase}")

    failures.extend(validate_adr_index(root / "docs/10-adr", root / "docs/10-adr/README.md"))

    skill = root / ".github/skills/erp-feature-development/SKILL.md"
    if skill.is_file():
        text = skill.read_text(encoding="utf-8", errors="replace")
        if not text.startswith("---\n") or not contains_phrase(text, "name: erp-feature-development") or not contains_phrase(text, "description:"):
            failures.append("ERP feature skill is missing required SKILL.md frontmatter")

    if failures:
        print("AI workflow validation: FAIL")
        for failure in failures:
            print(f"- {failure}")
        return 1

    print("AI workflow validation: PASS")
    print(f"Validated {len(REQUIRED_FILES)} required repository/workflow files.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
