import tempfile
import unittest
from pathlib import Path

from tools.ai.validate_ai_workflow import validate_adr_index


class ValidateAdrIndexTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temporary_directory = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary_directory.name)
        self.adr_dir = self.root / "docs" / "10-adr"
        self.adr_dir.mkdir(parents=True)
        self.index_path = self.adr_dir / "README.md"
        self.adr_path = self.adr_dir / "0001-example.md"
        self.adr_path.write_text(
            "# ADR-0001: Example Decision\n\n"
            "**Date**: 2026-01-02\n"
            "**Status**: Approved\n"
            "**Scope**: Example scope\n",
            encoding="utf-8",
        )
        self.index_path.write_text(
            "| ID | Title | Status | Date | Scope |\n"
            "|----|-------|--------|------|-------|\n"
            "| [0001](./0001-example.md) | Example Decision | Approved | 2026-01-02 | Example scope |\n",
            encoding="utf-8",
        )

    def tearDown(self) -> None:
        self.temporary_directory.cleanup()

    def test_accepts_matching_index_and_canonical_metadata(self) -> None:
        self.assertEqual(validate_adr_index(self.adr_dir, self.index_path), [])

    def test_rejects_unindexed_adr_file(self) -> None:
        (self.adr_dir / "0002-unlisted.md").write_text(
            "# ADR-0002: Unlisted\n**Date**: 2026-01-02\n"
            "**Status**: Proposed\n**Scope**: Example\n",
            encoding="utf-8",
        )

        errors = validate_adr_index(self.adr_dir, self.index_path)

        self.assertIn("ADR-0002: ADR file is not indexed", errors)

    def test_rejects_status_and_date_drift(self) -> None:
        self.adr_path.write_text(
            "# ADR-0001: Example Decision\n\n"
            "**Date**: 2026-01-03\n"
            "**Status**: Proposed\n"
            "**Scope**: Example scope\n",
            encoding="utf-8",
        )

        errors = validate_adr_index(self.adr_dir, self.index_path)

        self.assertIn(
            "ADR-0001: index status 'Approved' does not match file status 'Proposed'",
            errors,
        )
        self.assertIn(
            "ADR-0001: index date '2026-01-02' does not match file date '2026-01-03'",
            errors,
        )

    def test_rejects_missing_scope_and_noncanonical_status(self) -> None:
        self.adr_path.write_text(
            "# ADR-0001: Example Decision\n\n"
            "**Date**: 2026-01-02\n"
            "**Status**: Approved for implementation\n",
            encoding="utf-8",
        )

        errors = validate_adr_index(self.adr_dir, self.index_path)

        self.assertIn("ADR-0001: missing Scope metadata", errors)
        self.assertIn("ADR-0001: noncanonical file status 'Approved for implementation'", errors)


if __name__ == "__main__":
    unittest.main()
