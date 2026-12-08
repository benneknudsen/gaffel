#!/usr/bin/env bash
# Kopierer OpenDesign-projektets prototype ind i design/reference/.
# Kør efter hver designændring, så repoet altid viser den prototype der blev godkendt.
#
#   ./scripts/sync-design.sh          # kopierer
#   ./scripts/sync-design.sh --check  # viser kun forskelle, kopierer intet
set -euo pipefail

SRC="${OD_PROJECT_DIR:-$HOME/Library/Application Support/Open Design/namespaces/release-stable/data/projects/8cc24855-1ec8-45b3-8f21-f516b28fa604}"
DST="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/design/reference"

[ -d "$SRC" ] || { echo "OpenDesign-projektet findes ikke: $SRC" >&2; exit 1; }

# Kun det der er designet: siderne, den fælles CSS og de tre JS-moduler.
# three.js og lenis er tredjepart og hentes som npm-pakker — de kopieres ikke.
FILES=(assets/gaffel.css assets/gaffel.js assets/gaffel-plate.js assets/gaffel-timeline.js)
shopt -s nullglob
for f in "$SRC"/*.html; do FILES+=("$(basename "$f")"); done
shopt -u nullglob
mkdir -p "$DST/assets"

if [ "${1:-}" = "--check" ]; then
  for f in "${FILES[@]}"; do
    cmp -s "$SRC/$f" "$DST/$f" || echo "ændret: $f"
  done
  exit 0
fi

for f in "${FILES[@]}"; do cp "$SRC/$f" "$DST/$f"; done
cp "$SRC/README.md" "$DST/DESIGN-NOTES.md"

# Tredjepartsversioner, så de kan pinnes i package.json.
printf '%s\n' \
  "# Tredjepart i prototypen (kopieres ikke, installeres som npm-pakker)" \
  "" \
  "- Lenis — prototypen bruger 1.1.14 (\`assets/lenis.min.js\`)" \
  "- three.js — UMD-build fra 2023; \`REVISION\` er minificeret, så pinnet version" \
  "  skal verificeres mod de to moduler ved install" \
  > "$DST/VENDORED.md"

echo "synkroniseret: $(ls "$DST"/*.html | wc -l | tr -d ' ') sider + 4 filer i assets/"
