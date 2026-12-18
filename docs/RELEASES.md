# Release packaging checklist

The following filenames are planned, not yet published:

- `Novita-Translate-Chrome.zip`
- `Novita-Translate-Edge.zip`
- `Novita-Translate-Firefox.zip`

Before publishing any package:

1. Import the actual, verified extension source baseline (v1.6.18).
2. Check the manifest and permissions for the target browser.
3. Run JavaScript syntax checks and validate all JSON files.
4. Verify Search and independent lyric search.
5. Verify each of the four translation engines.
6. Verify existing subtitle, timed-lyrics, and synchronization behavior.
7. Confirm OCR is absent and the removed audio-capture/alignment controls have not returned.
8. Test the unpacked build in the actual browser.
9. Create the ZIP from the tested build and attach it to a GitHub Release.
10. For Android, test the chosen browser route before claiming support.
