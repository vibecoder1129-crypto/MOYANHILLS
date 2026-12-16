#!/bin/sh
# Cloudflare build: copy only the website files into dist/ (never supabase/, notes or .claude/).
# _headers (security headers + CSP) goes with them. Same file list as netlify.toml.
# worker.js is Cloudflare's own script (see wrangler.jsonc), not a file for visitors.
set -e
rm -rf dist
mkdir dist
cp -r *.html *.js *.css robots.txt sitemap.xml images fonts vendor _headers dist/
rm -f dist/worker.js
