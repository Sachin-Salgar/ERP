#!/usr/bin/env bash
set -euo pipefail

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
source "${repo_root}/scripts/lib/flutter-sdk.sh"

tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT

mkdir -p "${tmp}/source/flutter/bin"
mkdir -p "${tmp}/mock-bin"
printf '#!/usr/bin/env bash\nprintf verified-fixture\n' \
  >"${tmp}/source/flutter/bin/flutter"
chmod +x "${tmp}/source/flutter/bin/flutter"
tar -cJf "${tmp}/flutter.tar.xz" -C "${tmp}/source" flutter
expected_sha256="$(sha256sum "${tmp}/flutter.tar.xz" | cut -d ' ' -f 1)"
cat >"${tmp}/mock-bin/curl" <<'MOCK_CURL'
#!/usr/bin/env bash
set -euo pipefail
output=""
while (($#)); do
  if [[ "$1" == "-o" ]]; then
    output="$2"
    shift 2
  else
    shift
  fi
done
if [[ "${MOCK_CURL_FAIL:-0}" == "1" ]]; then
  exit 37
fi
cp -- "${MOCK_CURL_SOURCE}" "$output"
MOCK_CURL
chmod +x "${tmp}/mock-bin/curl"
export PATH="${tmp}/mock-bin:${PATH}"
export MOCK_CURL_SOURCE="${tmp}/flutter.tar.xz"
archive_url="https://fixture.invalid/flutter.tar.xz"

install_verified_flutter_sdk \
  "$archive_url" "$expected_sha256" "${tmp}/download.tar.xz" "${tmp}/sdk"
[[ "$("${tmp}/sdk/bin/flutter")" == "verified-fixture" ]]
echo "PASS: verified archive installs and executes."

mkdir -p "${tmp}/sdk/bin"
printf '#!/usr/bin/env bash\ntouch "%s"\n' "${tmp}/unverified-executed" \
  >"${tmp}/sdk/bin/flutter"
chmod +x "${tmp}/sdk/bin/flutter"
install_verified_flutter_sdk \
  "$archive_url" "$expected_sha256" "${tmp}/download.tar.xz" "${tmp}/sdk"
[[ "$("${tmp}/sdk/bin/flutter")" == "verified-fixture" ]]
[[ ! -e "${tmp}/unverified-executed" ]]
echo "PASS: an existing unverified executable is replaced before use."

mkdir -p "${tmp}/sdk/bin"
printf '#!/usr/bin/env bash\ntouch "%s"\n' "${tmp}/unverified-executed" \
  >"${tmp}/sdk/bin/flutter"
chmod +x "${tmp}/sdk/bin/flutter"
if install_verified_flutter_sdk \
  "$archive_url" "0000000000000000000000000000000000000000000000000000000000000000" \
  "${tmp}/download.tar.xz" "${tmp}/sdk"; then
  echo "ERROR: incorrect archive checksum was accepted." >&2
  exit 1
fi
[[ ! -e "${tmp}/sdk/bin/flutter" ]]
[[ ! -e "${tmp}/unverified-executed" ]]
echo "PASS: checksum mismatch fails without executing cached contents."

mkdir -p "${tmp}/sdk/bin"
printf '#!/usr/bin/env bash\ntouch "%s"\n' "${tmp}/unverified-executed" \
  >"${tmp}/sdk/bin/flutter"
chmod +x "${tmp}/sdk/bin/flutter"
if MOCK_CURL_FAIL=1 install_verified_flutter_sdk \
  "file://${tmp}/missing.tar.xz" "$expected_sha256" \
  "${tmp}/download.tar.xz" "${tmp}/sdk"; then
  echo "ERROR: missing archive was accepted." >&2
  exit 1
fi
[[ ! -e "${tmp}/sdk/bin/flutter" ]]
[[ ! -e "${tmp}/unverified-executed" ]]
echo "PASS: download failure fails closed."
