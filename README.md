# Ornadoc editor

A browser editor for Ornadoc ([editor.ornadoc.com](https://editor.ornadoc.com)): write on the left, see it live on the right as a **web page**, as **PDF pages** or as a **PowerPoint deck**, and download any of them.

The Ornadoc renderer is compiled to WebAssembly, so everything runs in the browser: there is no server, and documents never leave the device. `dist/` is plain static files.

```sh
./build.sh                              # build into dist/ with the newest Ornadoc version tag (needs Go and git)
ORNA_SRC=../ornadoc ./build.sh          # or with a local Ornadoc checkout (shown as version "dev")
(cd dist && python3 -m http.server 8080) # open http://localhost:8080
node --test test/*.test.mjs             # after a build, in a real Chrome (Node 22+): render, errors, syntax colors, suggestions, the three previews, .pptx export, phone layout
```

- Each build uses the newest Ornadoc version tag; the header shows it. After an Ornadoc release, publish the editor again to pick it up.
- `wasm/` exposes `orna.render(src)`, `orna.drawings(src)`, `orna.pptx(src, pngs)` and `orna.version` to the page. `build.sh` points its `go.mod` at the Ornadoc source in a copy under `.bin/`, and adds the [mermaid plugin](https://github.com/ornadoc/plugin-mermaid) (`ORNA_MERMAID`, default `../plugin-mermaid`), which is compiled in.
- The `.pptx` export shows charts and diagrams as pictures: `orna.drawings` gives a page for each, the browser draws it in a hidden frame, and `orna.pptx` puts the PNGs in the deck. What a browser cannot draw stays text.
- `web/` is the page: `index.html`, `app.js`, `style.css`. `build.sh` adds `orna.wasm`, Go's `wasm_exec.js`, the logo, starter documents (from Ornadoc's `examples/`) and [Paged.js](https://pagedjs.org) (pinned, checksum-checked), which lays out the PDF preview page by page.
- Syntax colors (`web/syntax.js`) paint a copy of the text under the textarea, so typing, undo and the caret stay native. Suggestions (`web/suggest.js`, Ctrl+Space) use the VS Code extension's [`catalog.js`](../vscode-ornadoc/catalog.js) and [`complete.js`](../vscode-ornadoc/complete.js), which `build.sh` wraps into `dist/complete.js` - add a block or property there and both editors offer it.
- The preview runs in a sandboxed iframe without `allow-same-origin`, so a document's scripts cannot reach the editor or its storage.
- Work is saved in the browser's local storage. One document at a time; files a document refers to (`include`, `src=`, local images) cannot be read - paste data inline instead.
- **Hosting:** serve `dist/` from any static host. Send `orna.wasm` as `application/wasm` (the editor falls back if not) and compressed: it is about 25 MB raw, about 6 MB with gzip or brotli.
- **Publishing:** pushing a version tag (`git tag v1.2.3 && git push origin v1.2.3`) builds, tests and publishes to GitHub Pages (`.github/workflows/pages.yml`). It needs, once: Settings > Pages > Source set to "GitHub Actions", and a `v*` tag rule in Settings > Environments > `github-pages`.
