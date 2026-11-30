#!/usr/bin/env bash
set -euo pipefail

# Vercel runs this before a Git deployment build.
# Exit 0 skips the build; exit 1 allows the build to proceed.
#
# Only Flutter frontend inputs and the Vercel build configuration should
# consume Vercel build capacity. Backend, database, documentation, and CI-only
# changes do not affect the static Flutter artifact.

if ! git rev-parse --verify HEAD^ >/dev/null 2>&1; then
  echo "No parent commit is available; allowing the initial Vercel build."
  exit 1
fi

if git diff --quiet HEAD^ HEAD -- frontend scripts/vercel-build.sh vercel.json; then
  echo "No frontend or Vercel build inputs changed; skipping this build."
  exit 0
fi

echo "Frontend or Vercel build inputs changed; proceeding with the build."
exit 1
