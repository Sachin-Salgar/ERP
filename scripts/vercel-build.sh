#!/usr/bin/env bash
set -euo pipefail

API_BASE_URL_VALUE="${API_BASE_URL:-}"
if ! node scripts/validate-api-base-url.mjs \
  "${API_BASE_URL_VALUE}" "${VERCEL_ENV:-}"; then
  exit 1
fi

# Keep Vercel's Flutter toolchain aligned with the Flutter version that
# generated this project. frontend/.metadata currently pins Flutter 3.47.1.
FLUTTER_VERSION="3.47.1"
FLUTTER_SHA256="a1d8166c0309267cb7dc99f1424eecf08b86946ad3b50723c6f59945964aea45"
FLUTTER_HOME="${HOME}/flutter-${FLUTTER_VERSION}-${FLUTTER_SHA256:0:12}"
FLUTTER_ARCHIVE="/tmp/flutter_linux_${FLUTTER_VERSION}-stable.tar.xz"
FLUTTER_URL="https://storage.googleapis.com/flutter_infra_release/releases/stable/linux/flutter_linux_${FLUTTER_VERSION}-stable.tar.xz"

source scripts/lib/flutter-sdk.sh
echo "Installing verified Flutter ${FLUTTER_VERSION}..."
install_verified_flutter_sdk \
  "${FLUTTER_URL}" \
  "${FLUTTER_SHA256}" \
  "${FLUTTER_ARCHIVE}" \
  "${FLUTTER_HOME}"

git config --global --add safe.directory "${FLUTTER_HOME}"

export PATH="${FLUTTER_HOME}/bin:${PATH}"

flutter --version
flutter config --enable-web

cd frontend
flutter pub get --enforce-lockfile

flutter build web --release \
  --dart-define="API_BASE_URL=${API_BASE_URL_VALUE}" \
  --base-href="/"

cd ..
echo "Flutter Web build completed: frontend/build/web"
