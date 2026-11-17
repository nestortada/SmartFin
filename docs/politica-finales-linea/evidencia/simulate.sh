#!/usr/bin/env bash
# Line-ending policy simulation in DISPOSABLE repositories under the scratchpad. Never touches the real repository's
# config, index or working tree (it only reads it with git archive / ls-files). All git config is LOCAL to the sims.
set -euo pipefail
WT="C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2"
E="C:/Users/nesto/AppData/Local/Temp/claude/79a6dc345b3b8617/6d934d60-e39b-49f5-aa99-bdd1f800e9c7/scratchpad/eol"
SIM="C:/sf-eol-20261116"
rm -rf "$SIM"; mkdir -p "$SIM/base"
# Reference bytes: committed content (LF index blobs) + the worktree diff (LF) + untracked files exactly as produced.
git -C "$WT" -c core.autocrlf=false archive --format=tar HEAD | tar -x -C "$SIM/base"
git -C "$WT" diff HEAD --binary > "$SIM/worktree.patch"
(cd "$SIM/base" && git -c core.autocrlf=false apply "$SIM/worktree.patch")
git -C "$WT" ls-files -o --exclude-standard -z | while IFS= read -r -d '' f; do mkdir -p "$SIM/base/$(dirname "$f")"; cp "$WT/$f" "$SIM/base/$f"; done
echo "base ready"
for variant in none proposed; do
  R="$SIM/repo-$variant"
  cp -r "$SIM/base" "$R"
  [ "$variant" = proposed ] && cp "$E/gitattributes.propuesto" "$R/.gitattributes"
  git -C "$R" init -q; git -C "$R" config core.longpaths true
  git -C "$R" config core.autocrlf true      # a Windows author, as in this checkout (local to the sim)
  git -C "$R" config core.safecrlf false
  git -C "$R" config user.name sim; git -C "$R" config user.email sim@example.invalid
  git -C "$R" add -A
  git -C "$R" commit -qm "sim $variant"
  git -c core.longpaths=true -c core.autocrlf=false clone -q "$R" "$SIM/clone-$variant-lf"
  git -c core.longpaths=true -c core.autocrlf=true clone -q "$R" "$SIM/clone-$variant-crlf"
  git -C "$SIM/clone-$variant-crlf" config core.autocrlf true
  echo "$variant done"
done
