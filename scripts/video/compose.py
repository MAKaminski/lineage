"""Mux the recorded frames, narration and music bed into public/video/.

Run from a work dir holding frames/, frames.json, scenes.json, script.json, vo_<id>.wav, music.wav
(see scripts/video/README.md). Needs ffmpeg/ffprobe.
"""
import json, subprocess

fr = json.load(open("frames.json")); sc = json.load(open("scenes.json"))
sj = {s["id"]: s for s in json.load(open("script.json"))}
t0 = fr[0]["t"]; LEAD = 0.3; END = fr[-1]["t"] - t0 + 1.2

with open("concat.txt", "w") as f:
    for a, b in zip(fr, fr[1:]):
        f.write(f"file '{a['file']}'\nduration {b['t'] - a['t']:.4f}\n")
    f.write(f"file '{fr[-1]['file']}'\nduration 1.2\nfile '{fr[-1]['file']}'\n")

def dur(p):
    return float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p], capture_output=True, text=True).stdout)

def ts(x):
    return f"{int(x // 60):02d}:{x % 60:06.3f}"

ins, flt, vtt = [], [], ["WEBVTT", ""]
for i, s in enumerate(sc):
    off = s["t"] - t0 + LEAD; vo = f"vo_{s['id']}.wav"; ms = int(off * 1000)
    ins += ["-i", vo]
    flt.append(f"[{i + 2}:a]aresample=44100,pan=stereo|c0=c0|c1=c0,adelay={ms}|{ms}[v{i}]")
    vtt += [f"{ts(max(0, off))} --> {ts(off + dur(vo))}", sj[s["id"]]["cap"], ""]
n = len(sc)
flt.append("".join(f"[v{i}]" for i in range(n)) + f"amix=inputs={n}:normalize=0,volume=1.6,asplit=2[vo][sc]")
flt.append("[1:a]volume=0.30[mu];[mu][sc]sidechaincompress=threshold=0.03:ratio=6:attack=20:release=350[duck]")
flt.append("[vo][duck]amix=inputs=2:normalize=0,alimiter=limit=0.95[aout]")
subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", "concat.txt", "-i", "music.wav", *ins,
                "-filter_complex", ";".join(flt), "-map", "0:v", "-map", "[aout]",
                "-vf", "fps=30,scale=1920:1080:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "30", "-tune", "stillimage",
                "-c:a", "aac", "-b:a", "128k", "-t", f"{END:.2f}", "-movflags", "+faststart", "lineage-explainer.mp4"], check=True)
open("lineage-explainer.vtt", "w").write("\n".join(vtt))
poster = min(fr, key=lambda f: abs(f["t"] - t0 - 20.6))["file"]
subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", poster, "-vf", "scale=1280:-2", "-q:v", "4", "lineage-explainer-poster.jpg"], check=True)
print(f"done: {END:.1f}s")
