#!/bin/sh
# Gera a pasta docs/ (o que vai para o ar no GitHub Pages)
set -e
rm -rf docs && mkdir docs
npx esbuild src/app.js --bundle --minify --format=iife --outfile=docs/app.js --log-level=warning
cp index.html docs/ && cp public/* docs/
echo "ok -> docs/"
