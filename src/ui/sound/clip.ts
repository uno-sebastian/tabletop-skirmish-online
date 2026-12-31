import scream from '../../sounds/scream.mp3?url';

/** The one sound that is a recording, see `src/sounds/README.md`. Null until it has been loaded. */
let clip: AudioBuffer | null = null, loading: Promise<void> | null = null;
/** Gets it ready to be played. If that fails, it is never heard, and nothing else changes. */
export function loadClip(): Promise<void> {
  return loading ??= (async () => {
    try {
      const r = await fetch(scream);
      if (r.ok) clip = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await r.arrayBuffer());
    } catch { /* No sound support, or offline. */ }
  })();
}
export const clipOf = () => clip;
