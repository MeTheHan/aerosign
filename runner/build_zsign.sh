#!/usr/bin/env bash
set -euo pipefail

OUT_DIR="${1:-/tmp/zsign-bin}"
mkdir -p "$OUT_DIR"

if [ -x "$OUT_DIR/zsign" ]; then
  echo "Using cached zsign binary at $OUT_DIR/zsign"
  exit 0
fi

echo "Building zsign from source (cached automatically for future runs)..."
sudo apt-get update -qq
sudo apt-get install -y -qq g++ libssl-dev zlib1g-dev git

BUILD_DIR="$(mktemp -d)"
trap 'rm -rf "$BUILD_DIR"' EXIT

git clone --depth 1 https://github.com/zhlynn/zsign.git "$BUILD_DIR/zsign"
cd "$BUILD_DIR/zsign"
g++ src/*.cpp src/common/*.cpp -lcrypto -lz -O3 -std=c++11 -o "$OUT_DIR/zsign"
chmod +x "$OUT_DIR/zsign"

echo "Built zsign successfully: $OUT_DIR/zsign"
