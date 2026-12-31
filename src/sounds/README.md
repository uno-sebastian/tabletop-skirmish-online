# Recorded sounds

Every other sound is made in the browser, see `src/ui/sound/recipes.ts`.

| File | From | Licence |
| --- | --- | --- |
| `scream.mp3` | Take 4 (27.17 to 28.47 seconds) of [S38-01 Man eaten by alligator; screams](https://freesound.org/people/craigsmith/sounds/675810/), from the 1950s, digitised by Craig Smith for USC Cinema | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) |

It was cut from the original with:

```
ffmpeg -ss 27.17 -i original.wav -t 1.3 -af "highpass=f=90,afade=t=in:d=0.01,afade=t=out:st=1.05:d=0.25,volume=2dB" -ac 1 -ar 44100 -b:a 96k -map_metadata -1 scream.mp3
```

It is an Easter egg, so the main README and the game don't mention it by name.
