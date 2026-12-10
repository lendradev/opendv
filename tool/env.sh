#!/usr/bin/env bash
# Source this before running Flutter/Dart commands, so caches and build
# artifacts land on an external SSD instead of the internal drive.
#
#   source tool/env.sh
#
# The cache root is configurable. Set OPENDV_CACHE_ROOT in your environment (or
# in a local, uncommitted file) if your external drive is not at
# /mnt/workstation. If it is unset, this script falls back to the default
# Flutter/Dart cache locations, so the project still works on a machine with a
# single disk.
#
# Do not add these to your shell profile. This file is the single place the
# paths are set, and it is committed so every contributor and CI job picks up
# the same setup.

# Root of the external SSD. Override before sourcing.
export OPENDV_CACHE_ROOT="${OPENDV_CACHE_ROOT:-/mnt/workstation/.cache}"

if [ -d "$OPENDV_CACHE_ROOT" ]; then
  export FVM_CACHE_PATH="$OPENDV_CACHE_ROOT/fvm"
  export PUB_CACHE="$OPENDV_CACHE_ROOT/pub/pub-cache"
  export TMPDIR="$OPENDV_CACHE_ROOT/tmp"
  mkdir -p "$FVM_CACHE_PATH" "$PUB_CACHE" "$TMPDIR"
else
  # No external drive here: use the platform defaults.
  unset FVM_CACHE_PATH
  unset PUB_CACHE
  unset TMPDIR
  echo "tool/env.sh: cache root '$OPENDV_CACHE_ROOT' not found, using default cache locations." >&2
fi

# Flutter/Dart need these for headless builds and for Linux desktop packaging.
export FLUTTER_SUPPRESS_ANALYTICS=true
export CI="${CI:-false}"
