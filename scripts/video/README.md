# Tour video

Re-cut `public/video/lineage-explainer.*` after a UI change. Everything is generated: no stock audio or footage.

```bash
REPO=$PWD; mkdir -p /tmp/tour && cp scripts/video/{script.json,music.py,compose.py} /tmp/tour && cd /tmp/tour
python3 -m venv venv && ./venv/bin/pip install piper-tts numpy
# CC0 voice (Piper "joe", medium): en_US-joe-medium.onnx + .onnx.json from huggingface.co/rhasspy/piper-voices
for id in $(python3 -c "import json;print(' '.join(s['id'] for s in json.load(open('script.json'))))"); do
  python3 -c "import json,sys;print(next(s['say'] for s in json.load(open('script.json')) if s['id']=='$id'))" \
    | ./venv/bin/piper -m en_US-joe-medium.onnx --length-scale 0.95 --sentence-silence 0.25 -f vo_$id.wav
done
node $REPO/scripts/video/record.mjs  # films the live site scene by scene (BASE= to point elsewhere)
./venv/bin/python music.py 58.5 # music bed, seconds ≥ video length
python3 compose.py              # → lineage-explainer.mp4 / .vtt / -poster.jpg
cp lineage-explainer* $REPO/public/video/
```

`script.json` holds each scene's narration (`say`, spelled for the voice) and caption (`cap`). Each scene lasts its narration plus 0.9 s, so editing a line re-times the cut.
