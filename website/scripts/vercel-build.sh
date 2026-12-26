#!/usr/bin/env bash
# Builds the site on Vercel, whose image (Amazon Linux 2023) lacks what compiles the Blood core.
# `vercel.json` runs this. Everywhere else, use `bun run build`.
set -euo pipefail
cd "$(dirname "$0")/.."

# Blood needs Clang 16 or newer, and the image's default package is 15.
llvm=19
dnf install -y -q --releasever=latest "clang$llvm" "lld$llvm"

version=$(sed -n 's/.*toolchain: "\(.*\)".*/\1/p' ../blood/workspace.blood)
installer=$(mktemp)
curl -fsSL --retry 3 "https://raw.githubusercontent.com/anomalyco/blood/v$version/tools/install/install.sh" -o "$installer"
sh "$installer" --version "$version"

export PATH="$HOME/.blood/bin:/usr/lib64/llvm$llvm/bin:$PATH"
export BLOOD_CC="/usr/lib64/llvm$llvm/bin/clang"
bun run build

# A glob that matches nothing doesn't fail the build, but the playground can't run without these.
if ! grep -q "interface CallableFunction extends Function" dist/assets/worker-*.js; then
  echo "The playground's worker is missing TypeScript's lib files." >&2
  exit 1
fi
