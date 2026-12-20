## YouTube Transcription overlay fix
- Whisper timestamped segments now drive the in-video subtitle overlay, showing original text above the translated line.
- If Whisper returns no usable timestamps, the panel reports that synchronization is unavailable instead of silently showing no overlay.

## v1.8.6 (unreleased)
- Fixed LRCLIB matching so a same-title song by a different artist is rejected when the video artist is known.


## 1.8.2
- Preserved the user's selected engine preference.

## 1.8.5
- Adds lyric-like public comments already loaded on the current YouTube video as an additional source inside Find lyrics independently.
- Preserves all existing independent lyric sources and translation engines.
- Does not add a separate button or alter the normal lyric search.

## v1.8.6 lyric-search correction (working build)
- LRCLIB now accepts exact matches against verified video-artist aliases (including parenthetical and channel names) and rejects unrelated same-title artists.
- Find lyrics independently now reads timestamped lyric lines from the YouTube video description and uses those real timestamps before remote lyric matches.
