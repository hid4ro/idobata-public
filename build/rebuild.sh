#!/bin/sh
set -eu
cd "$(dirname "$0")"
node build.js ../worker.js
node --check ../worker.js
