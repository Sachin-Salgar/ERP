install_verified_flutter_sdk() {
  local url="$1"
  local sha256="$2"
  local archive="$3"
  local install_dir="$4"
  local install_parent
  local staging_dir

  if [[ -z "$install_dir" || "$install_dir" == "/" ]]; then
    echo "ERROR: Refusing an unsafe Flutter SDK install directory." >&2
    return 1
  fi

  install_parent="$(dirname -- "$install_dir")"
  rm -rf -- "$install_dir" || return 1
  mkdir -p -- "$install_parent" || return 1

  if ! curl -fsSL "$url" -o "$archive"; then
    rm -f -- "$archive"
    echo "ERROR: Flutter SDK archive download failed." >&2
    return 1
  fi

  if ! printf '%s  %s\n' "$sha256" "$archive" |
    sha256sum --check --status; then
    rm -f -- "$archive"
    echo "ERROR: Flutter SDK archive SHA-256 verification failed." >&2
    return 1
  fi

  staging_dir="$(mktemp -d "${install_parent}/.flutter-sdk.XXXXXX")" || {
    rm -f -- "$archive"
    echo "ERROR: Could not create a temporary Flutter SDK directory." >&2
    return 1
  }
  if ! tar -xJf "$archive" -C "$staging_dir"; then
    rm -rf -- "$staging_dir"
    rm -f -- "$archive"
    echo "ERROR: Flutter SDK archive extraction failed." >&2
    return 1
  fi
  if [[ ! -x "${staging_dir}/flutter/bin/flutter" ]]; then
    rm -rf -- "$staging_dir"
    rm -f -- "$archive"
    echo "ERROR: Verified archive does not contain an executable Flutter SDK." >&2
    return 1
  fi
  if ! mv -- "${staging_dir}/flutter" "$install_dir"; then
    rm -rf -- "$staging_dir"
    rm -f -- "$archive"
    echo "ERROR: Could not install the verified Flutter SDK." >&2
    return 1
  fi

  rm -rf -- "$staging_dir"
  rm -f -- "$archive"
}
