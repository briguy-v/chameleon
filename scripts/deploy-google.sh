#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

set -a
source ./.env
set +a

: "${GOOGLE_SCRIPT_ID:?Missing script ID}"
: "${GOOGLE_DEPLOYMENT_ID:?Missing deployment ID}"

ROOT="$PWD"
CLASP="$ROOT/node_modules/.bin/clasp"
STAGE=$(mktemp -d)

trap 'rm -rf "$STAGE"' EXIT

cd "$STAGE"

# Download existing project and preserve its manifest
"$CLASP" clone-script "$GOOGLE_SCRIPT_ID"

# Identify the existing backend file
shopt -s nullglob
FILES=(*.gs *.js)

if [ "${#FILES[@]}" -ne 1 ]; then
  echo "Expected exactly one existing script file. Aborting."
  exit 1
fi

# Verify the existing deployment belongs to this project.
DEPLOYMENTS=$("$CLASP" list-deployments)
if ! printf '%s\n' "$DEPLOYMENTS" | grep -F -- "$GOOGLE_DEPLOYMENT_ID" >/dev/null; then
  echo "Deployment ID not found in the selected project. Aborting."
  exit 1
fi

# Replace it with your local backend
cp "$ROOT/google-scripts/chameleon.gs" "${FILES[0]}"

# Upload and update existing deployment
"$CLASP" push --force
"$CLASP" update-deployment "$GOOGLE_DEPLOYMENT_ID"
