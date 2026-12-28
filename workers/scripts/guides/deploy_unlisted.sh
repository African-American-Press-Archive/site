#!/usr/bin/env bash
# Topic guides, step 8: deploy guides (unlisted) from a clean worktree.
#
# workers/src usually holds other uncommitted work (issue notes, redirects, wrangler.toml
# changes) that must not ship by accident. This builds a detached worktree at HEAD, copies in
# only the guide files, and deploys from there.
#
# Copied in: every guides/*/guide.json, src/handlers/guides.ts, src/templates/guide-page.ts.
# Copied only if HEAD lacks the guide feature (they hold guide work not yet committed):
#   src/templates/layout.ts   (noindex option)   src/public/viewer.js   (?region= support)
# Patched only if HEAD lacks it: the /guides route in src/index.ts.
#
# Usage (from the repo root or workers/):
#   workers/scripts/guides/deploy_unlisted.sh            # dry run: build worktree, show diff
#   workers/scripts/guides/deploy_unlisted.sh --deploy   # also run wrangler deploy
set -euo pipefail

REPO=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
R="$REPO/workers"
W="${TMPDIR:-/tmp}/dp-guides-deploy-wt"
DEPLOY=${1:-}

cd "$REPO"
rm -rf "$W"; git worktree prune
git worktree add -q --detach "$W" HEAD
trap 'cd "$REPO" && git worktree remove --force "$W" 2>/dev/null || true' EXIT
cd "$W/workers"

cp "$R/src/handlers/guides.ts" src/handlers/
cp "$R/src/templates/guide-page.ts" src/templates/
grep -q "noindex" src/templates/layout.ts || cp "$R/src/templates/layout.ts" src/templates/
grep -q "targetRegion" src/public/viewer.js || cp "$R/src/public/viewer.js" src/public/
for f in "$R"/guides/*/guide.json; do
  g=$(basename "$(dirname "$f")"); mkdir -p "guides/$g"; cp "$f" "guides/$g/"
done
if ! grep -q "handlers/guides" src/index.ts; then
  python3 - <<'EOF'
p = 'src/index.ts'; s = open(p).read()
s = s.replace("import about from './handlers/about';\n", "import about from './handlers/about';\nimport guides from './handlers/guides';\n", 1)
s = s.replace("app.route('/about', about);\n", "app.route('/about', about);\napp.route('/guides', guides);\n", 1)
open(p, 'w').write(s)
EOF
fi

echo "== changes vs HEAD in the deploy worktree"
git status --short
git diff --stat
echo "== guides registered:"; grep -o "'[a-z-]*': [a-zA-Z]* as Guide\|^  [a-z]*: [a-zA-Z]* as Guide" src/handlers/guides.ts

if [ "$DEPLOY" = "--deploy" ]; then
  ln -s "$R/node_modules" node_modules
  npx wrangler deploy 2>&1 | grep -E "Uploaded|Version ID|rror" || true
  echo "Edge cache holds old pages up to an hour; check with ?v=N"
else
  echo "Dry run. Re-run with --deploy to publish."
fi
