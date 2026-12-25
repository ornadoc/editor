package main

import (
	"embed"
	"html"

	ornadoc "github.com/ornadoc/ornadoc"
	"github.com/ornadoc/ornadoc/core"
	"github.com/ornadoc/ornadoc/plugins"
	"gopkg.in/yaml.v3"
)

// mermaidFiles is the mermaid plugin, copied here by build.sh: a browser has no
// plugins folder to load it from.
//
//go:embed mermaid
var mermaidFiles embed.FS

// registerMermaid adds ```mermaid as the installed plugin does.
func registerMermaid() {
	read := func(name string) []byte {
		b, err := mermaidFiles.ReadFile("mermaid/" + name)
		if err != nil {
			panic(err) // a broken build
		}
		return b
	}
	var p plugins.Plugin
	if err := yaml.Unmarshal(read(plugins.Manifest), &p); err != nil {
		panic(err)
	}
	f := p.Fences["mermaid"]
	js := ""
	for _, name := range f.JS {
		js += string(read(name)) + "\n;"
	}
	ornadoc.RegisterFence("mermaid", core.Directive{Options: f.Options, CSS: f.CSS, JS: js,
		Render: func(_ *core.Context, b *core.Block) (string, error) {
			style, err := b.Style()
			if err != nil {
				return "", err
			}
			title := ""
			if t := b.Attrs["title"]; t != "" {
				title = `<div class="orna-title">` + html.EscapeString(t) + `</div>`
			}
			return `<div class="mermaid"` + style + `>` + title + `<pre>` + html.EscapeString(b.Body) + `</pre></div>`, nil
		}})
}
