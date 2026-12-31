# portfolio-blood

A one-page portfolio that is set in type by [Blood](https://blood-lang.org).

Two Blood programs do the work here, from one workspace:

- **`pkgs/typeset`** is a paragraph breaker: TeX's badness curve, a dynamic
  program over every legal break, a widow penalty, and the stretch each line
  needs to close the measure. It has unit tests that run with `blood test`.
- **`pkgs/web`** compiles `typeset` to a WebAssembly module (`dist/app.wasm`,
  ~11 KB). The page measures its own words, hands the widths to Blood, and lays
  out the lines Blood chose, justified to the exact measure, re-set on resize.
- **`pkgs/site`** emits `dist/index.html` at build time from the data in
  `pkgs/site/content.blood`. The markup is Blood output; no HTML file is
  hand-written.

The stylesheet and the ~150 lines of JavaScript that drive the module are in
`site/static/`. Blood has no DOM, so that shell stays hand-written.

## Build

```sh
# Blood 0.0.28 and Clang 16+ (wasm-ld) are needed
curl -fsSL https://blood-lang.org/install.sh | sh
export PATH="$HOME/.blood/bin:$PATH"
sh build.sh
python3 -m http.server -d dist 8000
```

Pushing to `main` runs `.github/workflows/pages.yml`, which tests the
typesetter, builds the module, emits the page and deploys `dist/` to GitHub
Pages.
