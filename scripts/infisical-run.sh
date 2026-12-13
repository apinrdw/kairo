#!/usr/bin/env bash
#
# Runs a command with one Infisical environment's secrets in its process env
# (ADR 0005). The deploy scripts use it to upload Worker secrets with each
# version:
#
#   scripts/infisical-run.sh <env> <path> [--secrets-file <file>] -- <command…>
#   scripts/infisical-run.sh staging /backend --secrets-file secrets.env -- cf deploy …
#
# <env> is an Infisical environment slug (dev, staging, prod) and <path> a
# folder in it (/backend, /storefront). With --secrets-file, every key the
# file names must have a non-empty value, so a missing secret fails the
# deploy instead of uploading an empty one.
#
# Auth: Workers Builds sets INFISICAL_UNIVERSAL_AUTH_CLIENT_ID and
# INFISICAL_UNIVERSAL_AUTH_CLIENT_SECRET (a machine identity per environment)
# as build secrets; locally your `infisical login` session is used. The
# project id comes from .infisical.yaml at the repo root.
set -euo pipefail

export INFISICAL_DISABLE_UPDATE_CHECK=true

if [[ "${1:-}" == "--check-secrets" ]]; then
  # Second stage, inside `infisical run`: check the keys, then run.
  file=$2
  shift 3 # --check-secrets <file> --
  missing=()
  while IFS= read -r line; do
    [[ "$line" =~ ^[[:space:]]*([A-Za-z_][A-Za-z0-9_]*)= ]] || continue
    key=${BASH_REMATCH[1]}
    [[ -n "${!key:-}" ]] || missing+=("$key")
  done <"$file"
  if ((${#missing[@]})); then
    echo "Infisical has no value for: ${missing[*]} (needed by $file)." >&2
    exit 1
  fi
  exec "$@"
fi

usage() {
  echo "Usage: $0 <env> <path> [--secrets-file <file>] -- <command…>" >&2
  exit 2
}

[[ $# -ge 3 ]] || usage
env=$1 path=$2
shift 2
secrets_file=""
if [[ "$1" == "--secrets-file" ]]; then
  secrets_file=$2
  shift 2
fi
[[ "${1:-}" == "--" ]] || usage
shift
[[ $# -ge 1 ]] || usage

repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
if [[ -z "${INFISICAL_PROJECT_ID:-}" ]]; then
  # `infisical init` writes `secrets-management: { project-id: … }`.
  INFISICAL_PROJECT_ID=$(sed -n 's/^[[:space:]]*project-id:[[:space:]]*"\{0,1\}\([^"[:space:]]*\)"\{0,1\}.*$/\1/p' "$repo_root/.infisical.yaml" 2>/dev/null || true)
fi
if [[ -z "$INFISICAL_PROJECT_ID" ]]; then
  echo "No Infisical project id: set INFISICAL_PROJECT_ID or run scripts/setup-infisical.sh." >&2
  exit 1
fi
export INFISICAL_PROJECT_ID

if [[ -n "${INFISICAL_UNIVERSAL_AUTH_CLIENT_ID:-}" && -z "${INFISICAL_TOKEN:-}" ]]; then
  INFISICAL_TOKEN=$(infisical login --method=universal-auth --silent --plain)
  export INFISICAL_TOKEN
fi

run=(infisical run --env="$env" --path="$path" --projectId="$INFISICAL_PROJECT_ID" --silent --)
if [[ -n "$secrets_file" ]]; then
  exec "${run[@]}" "${BASH_SOURCE[0]}" --check-secrets "$secrets_file" -- "$@"
fi
exec "${run[@]}" "$@"
