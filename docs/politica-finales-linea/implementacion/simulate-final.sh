#!/usr/bin/env bash
# Validation of the REAL .gitattributes (taken from the worktree) in DISPOSABLE repositories. Read-only for the real repo.
set -euo pipefail
WT="C:/Users/nesto/Proyectos/SmartFin/.claude/worktrees/musing-nobel-e1fca2"
SIM="${1:?sim dir}"
test -e "$SIM" && { echo "refusing: $SIM exists"; exit 1; }
mkdir -p "$SIM/base"
git -C "$WT" -c core.autocrlf=false archive --format=tar HEAD | tar -x -C "$SIM/base"
git -C "$WT" diff HEAD --binary > "$SIM/worktree.patch"
(cd "$SIM/base" && git -c core.autocrlf=false apply "$SIM/worktree.patch")
# Untracked files exactly as produced (this includes the new .gitattributes).
git -C "$WT" ls-files -o --exclude-standard -z | while IFS= read -r -d '' f; do mkdir -p "$SIM/base/$(dirname "$f")"; cp "$WT/$f" "$SIM/base/$f"; done
cmp "$WT/.gitattributes" "$SIM/base/.gitattributes"
echo "base ready"
R="$SIM/repo"
cp -r "$SIM/base" "$R"
git -C "$R" init -q; git -C "$R" config core.longpaths true
git -C "$R" config core.autocrlf true      # Windows author, as in the worktree (local config)
git -C "$R" config core.safecrlf false
git -C "$R" config user.name sim; git -C "$R" config user.email sim@example.invalid
git -C "$R" add -A
git -C "$R" commit -qm "sim final"
git -c core.longpaths=true -c core.autocrlf=false clone -q "$R" "$SIM/clone-lf"
git -c core.longpaths=true -c core.autocrlf=true clone -q "$R" "$SIM/clone-crlf"
git -C "$SIM/clone-crlf" config core.autocrlf true
git -C "$SIM/clone-lf" config core.longpaths true
git -C "$SIM/clone-crlf" config core.longpaths true
echo "clones ready"
