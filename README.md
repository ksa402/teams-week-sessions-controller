<div align="center">

<img src="src/icons/icon128.png" width="96" alt="">

# Teams Week Sessions Controller

Configure the meeting options of a whole week of Microsoft Teams sessions in one run.

<a href="https://chromewebstore.google.com/detail/nmfdkpoddkgbjecelnbhgdgikhbbhdge">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="store/chrome-web-store-dark.png">
    <img src="store/chrome-web-store-light.png" width="280" alt="Available in the Chrome Web Store">
  </picture>
</a>

[![Buy Me a Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-Support-FFDD00?logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/ksa402)

</div>

> **بالعربية:** ضبط خيارات جميع حصص الأسبوع في تقويم مايكروسوفت تيمز بضغطة واحدة.

![Screenshot](store/screenshot1_1280x800.png)

## Features

- 18 languages: Arabic, English, Spanish, Portuguese, French, German, Italian, Turkish, Indonesian, Filipino, Russian, Chinese, Japanese, Korean, Hindi, Bengali, Urdu and Persian; light or dark with your system
- Finds the sessions in the calendar's week view
- Turns off microphone, camera, chat and reactions, as you choose
- Floating panel with progress and a live log
- Pause, resume and stop at any point

![Screenshot](store/screenshot2_1280x800.png)

## Install

Get it from the [Chrome Web Store](https://chromewebstore.google.com/detail/nmfdkpoddkgbjecelnbhgdgikhbbhdge).

Or download the zip from the [latest release](https://github.com/ksa402/teams-week-sessions-controller/releases/latest), extract it, and add the folder with **Load unpacked** in `chrome://extensions` (Developer mode).

To run it from source:

1. Clone this repository.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Choose **Load unpacked** and select the `src` folder.

> The code here may be newer than the version in the store.

## Usage

1. Open the Teams or Outlook calendar on the web in **Week** view.
2. Choose the options to disable in the floating panel.
3. Start the run and leave the tab open until it finishes.

## Permissions and privacy

| Access | Why |
| --- | --- |
| `storage` | Saves your options |
| `activeTab` | Talks to the current tab from the popup |
| `Teams, Outlook and Office domains` | Reads the calendar and applies the options on the page |

Everything runs in your browser. See the [privacy policy](PRIVACY.md).

## Project structure

```text
src/                 # the extension itself
├── manifest.json
├── _locales/        # store name and description translations
├── content/         # scripts and styles that run on the page
├── icons/           # extension icons
├── popup/           # toolbar popup
└── shared/          # the design and code every popup shares
store/               # Chrome Web Store images
tools/package.py     # builds the store upload
```

## Development

```sh
npm install
npm run lint
npm run format
npm run package    # creates dist/<name>-<version>.zip
```

## Support

If this saves you time, you can [buy me a coffee](https://buymeacoffee.com/ksa402).

This is an independent project, not affiliated with or endorsed by Microsoft.
