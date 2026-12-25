// Command wasm exposes the Ornadoc renderer to the browser editor as
// globalThis.orna = { render(src), drawings(src), pptx(src, pngs), version }.
package main

import (
	"errors"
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

// drawings returns { pages }, an HTML page for each chart and diagram of a
// deck, or { error }. The browser draws them, which Go cannot wait for, so the
// pictures come back in a second call: pptx.
func drawings(_ js.Value, args []js.Value) any {
	pages := []any{}
	_, err := pptx.BuildWith([]byte(args[0].String()), ornadoc.Options{}, func(_ string, deck []byte) ([]byte, error) {
		r, err := ornadoc.RenderWith(deck, ornadoc.Options{})
		if err != nil {
			pages = append(pages, "") // keeps the order; nothing to draw
			return nil, err
		}
		pages = append(pages, string(r.HTML))
		return nil, errNotDrawn
	})
	if err != nil {
		return map[string]any{"error": err.Error()}
	}
	return map[string]any{"pages": pages}
}

var errNotDrawn = errors.New("not drawn")

// deck returns { bytes } (a Uint8Array of the .pptx) or { error }. Its second
// argument has the PNG (Uint8Array) of each page of drawings, or null.
func deck(_ js.Value, args []js.Value) any {
	next := 0
	b, err := pptx.BuildWith([]byte(args[0].String()), ornadoc.Options{}, func(string, []byte) ([]byte, error) {
		i := next
		next++
		if len(args) < 2 || i >= args[1].Length() || args[1].Index(i).IsNull() {
			return nil, errNotDrawn
		}
		png := make([]byte, args[1].Index(i).Length())
		js.CopyBytesToGo(png, args[1].Index(i))
		return png, nil
	})
	if err != nil {
		return map[string]any{"error": err.Error()}
	}
	out := js.Global().Get("Uint8Array").New(len(b))
	js.CopyBytesToJS(out, b)
	return map[string]any{"bytes": out}
}

func main() {
	registerMermaid()
	js.Global().Set("orna", map[string]any{"render": js.FuncOf(render), "drawings": js.FuncOf(drawings), "pptx": js.FuncOf(deck), "version": version})
	select {} // keep the functions alive
}
