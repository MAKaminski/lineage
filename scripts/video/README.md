# Tour video

Re-cut `public/video/lineage-explainer.*` after a UI change. Everything is generated: no stock audio or footage.

```bash
REPO=$PWD; mkdir -p /tmp/tour && cp scripts/video/{script.json,kokoro_say.py,music.py,compose.py} /tmp/tour && cd /tmp/tour
python3 -m venv venv && ./venv/bin/pip install kokoro-onnx soundfile numpy
# Kokoro v1.0 (Apache-2.0): kokoro-v1.0.onnx + voices-v1.0.bin from github.com/thewh1teagle/kokoro-onnx releases, into $PWD
./venv/bin/python kokoro_say.py . af_heart 1.0   # → vo_<id>.wav, one per scene
node $REPO/scripts/video/record.mjs              # films the live site scene by scene (BASE= to point elsewhere)
LEN=$(python3 -c "import json;f=json.load(open('frames.json'));print(f[-1]['t']-f[0]['t']+1.2)")
python3 music.py $LEN 0.3                        # music cut to scenes.json: riser, drop on "Meet Lineage", final chord
python3 compose.py                               # → lineage-explainer.mp4 / .vtt / -poster.jpg (-14 LUFS, fades)
cp lineage-explainer* $REPO/public/video/
```

`script.json` holds each scene's narration (`say`, spelled for the voice) and caption (`cap`). Each scene lasts its narration plus `PAD` (0.55 s), or its `hold` in `record.mjs` when the animation needs longer, so editing a line re-times the cut and the music.
