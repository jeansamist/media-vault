#!/usr/bin/env bash
# Creates the analyzer's Python environment (CLIP tagging, gallery-dl for Instagram) and fetches
# the CLIP model (ONNX, quantized, no PyTorch).
set -euo pipefail
cd "$(dirname "$0")/.."

PYTHON="${PYTHON:-python3}"
MODEL_DIR="storage/app/models/clip"
BASE="https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/main"

if [ ! -x analyzer/.venv/bin/python ]; then
  "$PYTHON" -m venv analyzer/.venv
fi
analyzer/.venv/bin/python -m pip install --quiet --upgrade pip
analyzer/.venv/bin/python -m pip install --quiet onnxruntime==1.19.2 numpy pillow tokenizers gallery-dl

mkdir -p "$MODEL_DIR"
for file in onnx/vision_model_quantized.onnx onnx/text_model_quantized.onnx tokenizer.json; do
  target="$MODEL_DIR/$(basename "$file")"
  if [ ! -s "$target" ]; then
    echo "Downloading $file"
    curl -fL --retry 3 -o "$target.tmp" "$BASE/$file"
    mv "$target.tmp" "$target"
  fi
done
echo "Analyzer ready."
