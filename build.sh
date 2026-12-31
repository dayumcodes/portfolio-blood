#!/bin/sh
# Build the site into dist/. Needs Blood on PATH and Clang 16+ (for wasm-ld).
set -eu
mkdir -p dist
blood test
blood build pkgs/web --target wasm32-unknown-unknown --emit cdylib -o dist/app.wasm
blood run site.main
cp site/static/style.css site/static/main.js dist/
echo "dist/ is ready"
