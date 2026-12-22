// Command wasm exposes the Ornadoc renderer to the browser editor as
// globalThis.orna = { render(src), pptx(src), version }.
package main

import (
	"syscall/js"

	ornadoc "github.com/ornadoc/ornadoc"
	"github.com/ornadoc/ornadoc/pptx"
)

// version is the Ornadoc release built in, set by build.sh: -ldflags "-X main.version=v1.2.3".
var version = "dev"

// render returns { html, layout } or { error }.
func render(_ js.Value, args []js.Value) any {
	r, err := ornadoc.RenderWith([]byte(args[0].String()), ornadoc.Options{})
	if err != nil {
		return map[string]any{"error": err.Error()}
	}
	return map[string]any{"html": string(r.HTML), "layout": r.Meta["layout"], "title": r.Meta["title"]}
}

// deck returns { bytes } (a Uint8Array of the .pptx) or { error }.
func deck(_ js.Value, args []js.Value) any {
	b, err := pptx.Build([]byte(args[0].String()), ornadoc.Options{})
	if err != nil {
		return map[string]any{"error": err.Error()}
	}
	out := js.Global().Get("Uint8Array").New(len(b))
	js.CopyBytesToJS(out, b)
	return map[string]any{"bytes": out}
}

func main() {
	js.Global().Set("orna", map[string]any{"render": js.FuncOf(render), "pptx": js.FuncOf(deck), "version": version})
	select {} // keep the functions alive
}
