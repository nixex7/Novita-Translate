# Browser compatibility plan

## Shared baseline

Keep one source project and preserve the same user-facing capabilities. Use small browser adapters for manifest differences, background execution, storage, permissions, and scripting APIs.

## Google Chrome

Primary desktop target. Build and validate the Chrome package first.

## Microsoft Edge

Use the Chromium build where APIs and manifest behavior are compatible. Test independently in Edge before publishing its ZIP.

## Mozilla Firefox

Create a Firefox-specific manifest/build configuration only where required. Verify background service behavior, permissions, storage, scripting, and content-script injection without deleting features.

## Android

- Do not label the desktop Chrome extension as Android-compatible.
- Chrome for Android does not directly install standard desktop Chrome extensions.
- Evaluate Firefox for Android's supported extension mechanism and APIs.
- Evaluate Edge Android separately; do not promise extension support without a working test.
- Publish an Android guide only after a real installation and feature test.

## Feature preservation checklist

- [ ] Search and Search Lyrics on Google
- [ ] Independent lyric search (not dependent on YouTube captions)
- [ ] MyMemory
- [ ] Lingva Translate
- [ ] Apertium
- [ ] LibreTranslate
- [ ] Existing subtitle and timed-lyrics behavior
- [ ] Existing working synchronization paths
- [ ] OCR remains removed
- [ ] “Align original lyric” and manual audio capture remain removed
