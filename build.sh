#!/usr/bin/env bash
# Builds the browser editor (editor.ornadoc.com) into dist/: the Ornadoc
# renderer compiled to WebAssembly, plus the static page in web/.
# By default it builds the newest Ornadoc version tag (v1.2.3; no pre-releases).
#   ORNA_SRC=/path/to/repo  build from a local Ornadoc source instead (version "dev")
#   ORNA_MERMAID=/path/to/repo the mermaid plugin, built in for diagrams (default ../plugin-mermaid)
set -euo pipefail
cd "$(dirname "$0")"

if [[ -n "${ORNA_SRC:-}" ]]; then
  [[ -d "$ORNA_SRC" ]] || { echo "ORNA_SRC=$ORNA_SRC is not a folder" >&2; exit 1; }
  src="$(realpath "$ORNA_SRC")" ver=dev
else
  repo=https://github.com/ornadoc/ornadoc
  ver="$(git ls-remote --tags --refs --sort=v:refname "$repo" | sed -nE 's|.*refs/tags/(v[0-9]+\.[0-9]+\.[0-9]+)$|\1|p' | tail -1)"
  [[ -n "$ver" ]] || { echo "no version tag found in $repo" >&2; exit 1; }
  echo "building with Ornadoc $ver"
  src="$PWD/.bin/ornadoc-$ver"
  [[ -d "$src" ]] || git clone -q --depth 1 --branch "$ver" "$repo" "$src"
fi

# Paged.js lays the PDF preview out page by page; pinned and checked.
paged_url="https://unpkg.com/pagedjs@0.4.3/dist/paged.polyfill.min.js"
paged_sha="f44e35a6d5106d819c3415fd38591de04d3834343c14e50a562b84257e204692"

rm -rf dist .bin/wasm && mkdir -p dist/templates .bin
cp -r wasm .bin/wasm
mermaid="${ORNA_MERMAID:-../plugin-mermaid}"
mkdir .bin/wasm/mermaid
cp "$mermaid"/{plugin.yaml,mermaid.min.js,init.js} .bin/wasm/mermaid/
(
  cd .bin/wasm
  go mod edit -replace="github.com/ornadoc/ornadoc=$src"
  go mod tidy
  GOOS=js GOARCH=wasm go build -trimpath -ldflags="-s -w -X main.version=$ver" -o ../../dist/orna.wasm .
  # wasm_exec.js must come from the same Go that built orna.wasm (asked here, where go.mod picks the toolchain).
  cp "$(go env GOROOT)/lib/wasm/wasm_exec.js" ../../dist/
)

if [[ ! -f .bin/paged.js ]] || ! echo "$paged_sha  .bin/paged.js" | sha256sum -c --quiet 2>/dev/null; then
  curl -fsSL "$paged_url" -o .bin/paged.js
fi
echo "$paged_sha  .bin/paged.js" | sha256sum -c --quiet
cp .bin/paged.js dist/paged.js

# Starter documents: Ornadoc's examples that need no other files.
cp "$src/examples/proposal.orna" dist/templates/document.orna
cp "$src/examples/slides.orna" dist/templates/slides.orna
cp "$src/examples/product-page.orna" dist/templates/page.orna

cp web/* dist/
# Suggestions reuse the VS Code extension's catalog and completion logic (CommonJS), wrapped for the browser.
ext=../vscode-ornadoc
{
  echo '(function () { var mods = {};'
  echo '(function (module) {'; cat "$ext/catalog.js"; echo '; mods.catalog = module.exports; })({});'
  echo '(function (module, require) {'; cat "$ext/complete.js"; echo '; window.ornaComplete = module.exports; })({}, function () { return mods.catalog; });'
  echo '})();'
} > dist/complete.js
cp ../website/site/logo-white.svg ../website/site/favicon.svg dist/
echo "built dist/ - serve it, e.g.: (cd dist && python3 -m http.server 8080)"
