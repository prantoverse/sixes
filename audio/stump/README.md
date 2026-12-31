# Stump mic voice clips

Recorded by Pranto (Dec 2026). Each clip is trimmed to the line, lightly de-noised, filtered to sound like a stump mic,
and matched in loudness (about -14 LUFS, peaks under -1 dB).

`clips.json` maps each line in `STUMP` (js/main.js) to its file, in the same order. A line with no file falls back
to the radio murmur. To add or replace a clip: save it here as .mp3, update `clips.json`, run `python3 tools/bump.py`.
