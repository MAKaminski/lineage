import json, sys, soundfile as sf
from kokoro_onnx import Kokoro
T = sys.argv[1]; voice = sys.argv[2]; speed = float(sys.argv[3])
k = Kokoro(f"{T}/kokoro-v1.0.onnx", f"{T}/voices-v1.0.bin")
for s in json.load(open("script.json")):
    a, sr = k.create(s["say"], voice=voice, speed=speed, lang="en-us")
    sf.write(f"vo_{s['id']}.wav", a, sr); print(s["id"], round(len(a)/sr, 2))
