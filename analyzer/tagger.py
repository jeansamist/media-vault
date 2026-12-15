"""Tags images and videos with a zero-shot CLIP model (ONNX, no PyTorch).

Usage: tagger.py tag <image-or-video-path-or-url>...

Prints {"tags": [{"name": ..., "score": ...}], "embedding": [512 floats]} on success and
{"error": ...} with exit status 1 on failure. The embedding is the L2-normalized mean of the
image or frame embeddings, which the vault uses to find visually similar media.
"""

import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.request

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MODEL_DIR = os.environ.get("ANALYZER_MODELS", os.path.join(BASE, "storage", "app", "models", "clip"))
FFMPEG = os.environ.get("ANALYZER_FFMPEG", "ffmpeg")
FFPROBE = os.environ.get("ANALYZER_FFPROBE", "ffprobe")

THRESHOLD = 0.08
MAX_TAGS = 8
TEMPERATURE = 100.0
MEAN = (0.48145466, 0.4578275, 0.40821073)
STD = (0.26862954, 0.26130258, 0.27577711)
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"}

VOCABULARY = [
    # People and subjects
    "people", "a crowd", "a portrait", "a child", "a baby", "a family", "a couple", "a woman", "a man",
    "a selfie", "dancing", "singing", "a speech", "an interview", "a podcast", "a vlog", "a reaction video",
    # Animals
    "animals", "a dog", "a cat", "a bird", "a horse", "fish", "wildlife", "insects", "a farm animal",
    # Nature and places
    "nature", "a forest", "mountains", "the beach", "the ocean", "underwater", "a lake", "a river",
    "a desert", "snow", "a sunset", "the sky", "space", "a garden", "flowers", "a city", "a street",
    "architecture", "a building interior", "a house", "a kitchen", "an office", "a classroom",
    "a stadium", "a stage", "a concert", "a nightclub", "a restaurant", "a shop", "a market", "a park",
    "a village", "aerial footage", "night time", "rain", "a storm",
    # Activities and genres
    "music", "a music video", "a live performance", "a guitar", "a piano", "drums", "a dj set",
    "sports", "football", "basketball", "tennis", "running", "cycling", "swimming", "skateboarding",
    "surfing", "skiing", "boxing", "martial arts", "fitness", "yoga", "a gym workout", "motorsport",
    "gaming", "a video game", "esports", "a tutorial", "a lecture", "a how-to guide", "a review",
    "an unboxing", "a product demo", "news", "politics", "a documentary", "history", "science",
    "technology", "a computer screen", "programming", "a smartphone", "electronics", "robots",
    "comedy", "a prank", "a movie trailer", "a movie scene", "a tv show", "a cartoon", "animation",
    "anime", "3d animation", "a slideshow", "text on screen", "a meme", "a wedding", "a party",
    "a birthday", "a holiday celebration", "a festival", "religion", "fashion", "makeup", "hair styling",
    "art", "a painting", "drawing", "photography", "crafts", "woodworking", "home improvement",
    "food", "cooking", "baking", "a recipe", "drinks", "coffee", "a restaurant meal",
    "travel", "a road trip", "a hotel", "an airport", "an airplane", "a train", "a boat",
    "cars", "a motorcycle", "trucks", "a bicycle", "traffic", "a car review",
    "business", "finance", "a chart", "a map", "medicine", "health", "education", "kids content",
    "toys", "a toy review", "a magic trick", "an experiment", "military", "a weapon", "fire",
    "an explosion", "a disaster", "construction", "agriculture", "a timelapse", "slow motion",
    "black and white footage", "vintage footage", "a screen recording", "a webcam recording",
]


def fail(message):
    print(json.dumps({"error": str(message)}))
    sys.exit(1)


def label(tag):
    for article in ("a ", "an ", "the "):
        if tag.startswith(article):
            return tag[len(article):]
    return tag


def normalize(vectors):
    import numpy as np

    return vectors / np.linalg.norm(vectors, axis=-1, keepdims=True)


def text_embeddings():
    import numpy as np

    digest = hashlib.sha256(("\n".join(VOCABULARY)).encode()).hexdigest()[:16]
    cache = os.path.join(MODEL_DIR, "text_embeddings.npy")
    marker = cache + ".key"
    if os.path.exists(cache) and os.path.exists(marker):
        with open(marker) as handle:
            if handle.read().strip() == digest:
                return np.load(cache)

    import onnxruntime
    from tokenizers import Tokenizer

    tokenizer = Tokenizer.from_file(os.path.join(MODEL_DIR, "tokenizer.json"))
    session = onnxruntime.InferenceSession(
        os.path.join(MODEL_DIR, "text_model_quantized.onnx"), providers=["CPUExecutionProvider"]
    )
    rows = []
    for tag in VOCABULARY:
        ids = tokenizer.encode("a photo of " + tag).ids[:77]
        output = session.run(None, {"input_ids": np.array([ids], dtype=np.int64)})[0]
        rows.append(output[0])
    embeddings = normalize(np.stack(rows).astype(np.float32))
    np.save(cache, embeddings)
    with open(marker, "w") as handle:
        handle.write(digest)
    return embeddings


def preprocess(path):
    import numpy as np
    from PIL import Image

    image = Image.open(path).convert("RGB")
    width, height = image.size
    scale = 224 / min(width, height)
    image = image.resize((max(224, round(width * scale)), max(224, round(height * scale))), Image.BICUBIC)
    width, height = image.size
    left, top = (width - 224) // 2, (height - 224) // 2
    image = image.crop((left, top, left + 224, top + 224))
    pixels = np.asarray(image, dtype=np.float32) / 255.0
    pixels = (pixels - np.array(MEAN, dtype=np.float32)) / np.array(STD, dtype=np.float32)
    return pixels.transpose(2, 0, 1)


def duration_of(path):
    output = subprocess.run(
        [FFPROBE, "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", path],
        capture_output=True, text=True, timeout=30,
    ).stdout.strip()
    try:
        return float(output)
    except ValueError:
        return 0.0


def frames_of(path, workdir):
    duration = duration_of(path)
    frames = []
    for index, fraction in enumerate((0.15, 0.5, 0.85)):
        target = os.path.join(workdir, "frame-%d.jpg" % index)
        subprocess.run(
            [FFMPEG, "-v", "error", "-y", "-ss", "%.2f" % (duration * fraction), "-i", path,
             "-frames:v", "1", "-vf", "scale=448:-2", target],
            capture_output=True, timeout=60,
        )
        if os.path.exists(target) and os.path.getsize(target) > 0:
            frames.append(target)
    return frames


def fetch(url, workdir, index):
    if not url.startswith(("http://", "https://")):
        raise ValueError("Only http(s) URLs are supported.")
    target = os.path.join(workdir, "remote-%d" % index)
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=20) as response, open(target, "wb") as handle:
        shutil.copyfileobj(response, handle, 20 * 1024 * 1024)
    return target


def images_for(sources, workdir):
    images = []
    for index, source in enumerate(sources):
        try:
            path = fetch(source, workdir, index) if "://" in source else source
            if not os.path.exists(path):
                continue
            extension = os.path.splitext(path)[1].lower()
            if extension in IMAGE_EXTENSIONS or "://" in source:
                images.append(path)
            else:
                images.extend(frames_of(path, workdir))
        except Exception as error:  # A bad source should not sink the others.
            sys.stderr.write("skipping %s: %s\n" % (source, error))
    return images


def tag(sources):
    import numpy as np
    import onnxruntime

    workdir = tempfile.mkdtemp(prefix="analyzer-")
    try:
        images = images_for(sources, workdir)
        pixels = []
        for path in images:
            try:
                pixels.append(preprocess(path))
            except Exception as error:
                sys.stderr.write("unreadable image %s: %s\n" % (path, error))
        if not pixels:
            fail("No readable image or video frame was found.")

        session = onnxruntime.InferenceSession(
            os.path.join(MODEL_DIR, "vision_model_quantized.onnx"), providers=["CPUExecutionProvider"]
        )
        embeddings = normalize(session.run(None, {"pixel_values": np.stack(pixels)})[0])
        logits = TEMPERATURE * embeddings @ text_embeddings().T
        logits -= logits.max(axis=1, keepdims=True)
        probabilities = np.exp(logits)
        probabilities /= probabilities.sum(axis=1, keepdims=True)
        # Blend the mean (what the whole video is about) with the max (what one frame clearly shows).
        scores = 0.5 * probabilities.mean(axis=0) + 0.5 * probabilities.max(axis=0)
        centroid = embeddings.mean(axis=0)
        centroid = centroid / max(float(np.linalg.norm(centroid)), 1e-12)
    finally:
        shutil.rmtree(workdir, ignore_errors=True)

    tags, seen = [], set()
    for index in np.argsort(-scores):
        name = label(VOCABULARY[index])
        if scores[index] < THRESHOLD or len(tags) >= MAX_TAGS:
            break
        if name not in seen:
            seen.add(name)
            tags.append({"name": name, "score": round(float(scores[index]), 4)})
    return tags, [round(float(value), 5) for value in centroid]


def main():
    if len(sys.argv) < 3 or sys.argv[1] != "tag":
        fail("Usage: tagger.py tag <image-or-video-path-or-url>...")
    for required in ("vision_model_quantized.onnx", "text_model_quantized.onnx", "tokenizer.json"):
        if not os.path.exists(os.path.join(MODEL_DIR, required)):
            fail("Model file %s is missing. Run analyzer/setup.sh." % required)
    try:
        tags, embedding = tag(sys.argv[2:])
        print(json.dumps({"tags": tags, "embedding": embedding}))
    except SystemExit:
        raise
    except Exception as error:
        fail(error)


if __name__ == "__main__":
    main()
