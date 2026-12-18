# Installing Novita Translate

## Google Chrome (Windows / desktop)

1. Download the Chrome ZIP from the project's GitHub Releases when it is published.
2. Extract the ZIP into a permanent folder.
3. Open `chrome://extensions/`.
4. Enable **Developer mode**.
5. Select **Load unpacked**.
6. Choose the extracted extension folder containing `manifest.json`.

## Microsoft Edge (desktop)

1. Download and extract the Edge ZIP when it is published.
2. Open `edge://extensions/`.
3. Enable **Developer mode**.
4. Select **Load unpacked**.
5. Choose the extracted folder containing `manifest.json`.

## Mozilla Firefox (desktop)

Use the dedicated Firefox package when it is published. Its manifest and any browser-specific APIs will be adapted separately; do not assume the Chrome ZIP is interchangeable.

## Android

Android support is planned as a separate compatibility target. Chrome for Android does not support installing ordinary desktop Chrome extensions directly. Firefox for Android may offer an extension route subject to its supported add-on rules. Follow the Android-specific instructions when that package is ready.

## Important checks

- Keep the extracted folder in place while using an unpacked installation.
- The repository does not yet publish installable ZIP packages; documentation is being prepared before importing and validating the extension source.
