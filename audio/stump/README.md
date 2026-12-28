# Stump mic voice clips (optional)

Without clips the game shows the caption with a short radio murmur.
To use real voices, record each line (phone voice memo is fine, ~1–2 s, trimmed), save as .mp3 here,
and list them in `clips.json` in the same order as the lines in `STUMP` in `js/main.js`:

```json
{
  "runup":    ["khuti.mp3", "chol.mp3", "full.mp3", "aste.mp3"],
  "dot":      ["valo.mp3", "arekta.mp3", "dot.mp3", "line.mp3"],
  "beaten":   ["dorai.mp3", "pa.mp3", "dekhe.mp3", "uff.mp3"],
  "boundary": ["ki-bol.mp3", "khuti2.mp3", "ghum.mp3", "line2.mp3"],
  "extra":    ["ki-bol2.mp3", "koi.mp3", "khuti3.mp3", "ump.mp3"],
  "wicket":   ["yes.mp3", "koisilam.mp3", "jaa.mp3", "eitai.mp3"]
}
```
Leave out any you haven't recorded; those fall back to the murmur. Run `python3 tools/bump.py` after adding.
