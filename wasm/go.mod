module github.com/ornadoc/ornadoc-tools/editor/wasm

go 1.27.0

require github.com/ornadoc/ornadoc v0.0.0

// build.sh points this at the Ornadoc source ($ORNA_SRC) in a copy of this folder.
replace github.com/ornadoc/ornadoc => ../../../ornadoc
