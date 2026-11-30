"""Assemble the introduction from browser captures using FFmpeg."""

from array import array
from math import exp, pi, sin
from pathlib import Path
import subprocess
import sys
import wave


def ffmpeg(*args):
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", *map(str, args)],
        check=True,
    )


def score(path, duration):
    """Synthesize a quiet original bed and a cue for the visible selection."""
    rate = 48000
    frames = array("h")
    for index in range(duration * rate):
        t = index / rate
        envelope = min(1, t / 2.1, (duration - t) / 2.8)
        phrase = int(t // 6) % 4
        notes = [(98, 146.83), (110, 164.81), (92.50, 138.59), (98, 130.81)][phrase]
        beat = t % 1.5
        phrase_time = t % 6
        swell = min(1, phrase_time / 1.1, (6 - phrase_time) / 1.7)
        tone = (
            0.012 * sin(2 * pi * notes[0] * t)
            + 0.009 * sin(2 * pi * notes[1] * t + 0.1 * sin(t))
        ) * swell
        pulse = 0.014 * (1 - exp(-beat * 22)) * exp(-beat * 4) * sin(2 * pi * 196 * t)
        cue = 0
        for at in (5, 10, 13, 21, 30, 34, 43, 51):
            delay = t - at
            if 0 <= delay < 0.18:
                cue += 0.023 * (1 - exp(-delay * 120)) * exp(-delay * 20) * sin(2 * pi * 420 * delay)
        frames.append(round((tone + pulse + cue) * envelope * 3.5 * 32767))
    with wave.open(str(path), "wb") as output:
        output.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        output.writeframes(frames.tobytes())


takes = Path(sys.argv[1]).resolve()
media = Path(sys.argv[2]).resolve()
media.mkdir(parents=True, exist_ok=True)

timeline = [
    ("01-question.webm", 5),
    ("02-product.png", 5),
    ("03-drill.webm", 11),
    ("04-event.webm", 9),
    ("05-result.webm", 13),
    ("06-evidence.webm", 8),
    ("07-close.webm", 9),
]
segments = []
for filename, duration in timeline:
    take = takes / filename
    output = takes / (take.stem + "-segment.mp4")
    motion = take.suffix == ".webm"
    source = ("-ss", "0.55", "-i", take) if motion else ("-loop", "1", "-framerate", "30", "-i", take)
    filter_chain = "scale=1920:1080:flags=lanczos,fps=30,setsar=1"
    if motion:
        filter_chain += ",tpad=stop_mode=clone:stop_duration=10"
    ffmpeg(
        *source, "-an", "-t", duration, "-vf", filter_chain, "-c:v", "libx264",
        "-profile:v", "high", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
        "-threads", "5", output,
    )
    segments.append(output)

playlist = takes / "segments.txt"
playlist.write_text("".join(f"file '{segment.name}'\n" for segment in segments))
audio = takes / "sound.wav"
score(audio, sum(seconds for _, seconds in timeline))
ffmpeg(
    "-f", "concat", "-safe", "0", "-i", playlist, "-i", audio,
    "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart",
    "-shortest", media / "inference-trace.mp4",
)
for source, target in [
    ("poster.png", "film-poster.webp"),
    ("viewer-desktop.png", "viewer-desktop.webp"),
    ("viewer-mobile.png", "viewer-mobile.webp"),
]:
    ffmpeg("-i", takes / source, "-frames:v", "1", "-c:v", "libwebp", "-quality", "88", media / target)
