#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "${tmp_dir}"' EXIT

mkdir -p "${tmp_dir}/scripts" "${tmp_dir}/frontend"
cp "${repo_root}/scripts/vercel-ignore-build.sh" "${tmp_dir}/scripts/vercel-ignore-build.sh"
cd "${tmp_dir}"

git init -q
git config user.name "Vercel Ignore Build Test"
git config user.email "vercel-ignore-build-test@example.invalid"
printf '%s\n' '{"buildCommand":"bash scripts/vercel-build.sh"}' > vercel.json
printf '%s\n' 'flutter frontend' > frontend/main.dart
printf '%s\n' 'flutter build web' > scripts/vercel-build.sh
git add .
git commit -qm "test fixture baseline"

# A backend-only change must be ignored by Vercel.
printf '%s\n' 'backend-only change' > backend.ts
git add backend.ts
git commit -qm "backend-only change"
if ! bash scripts/vercel-ignore-build.sh; then
  echo "Expected backend-only changes to skip the Vercel build." >&2
  exit 1
fi

# A frontend change must allow the Vercel build to proceed.
printf '%s\n' 'frontend change' >> frontend/main.dart
git add frontend/main.dart
git commit -qm "frontend change"
if bash scripts/vercel-ignore-build.sh; then
  echo "Expected frontend changes to trigger the Vercel build." >&2
  exit 1
fi

echo "Vercel ignore-build behavior verified."
