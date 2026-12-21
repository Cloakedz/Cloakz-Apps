# Redcrow Games

A launcher for your own games. It installs them, starts them and keeps them up to date. An update overwrites the old version and keeps your saves.

## Updating a game on your own PC

Drop the new `.zip` (or folder, or single `.html`) anywhere on the window. The launcher recognises the game by its file name and offers to update it. You can also pick the game yourself.

## Sending an update to everyone

1. In **Settings**, turn on **I make these games** (once).
2. Update the game on your own PC as above and try it.
3. Open the game's **⋯** menu and choose **Publish an update**. The launcher makes a `.zip` in `Downloads\Redcrow Games` and opens GitHub with the details filled in.
4. Drag the `.zip` onto that page and press **Publish release**.

Every copy of the launcher checks when it opens and every 3 hours, and installs the update by itself (never while the game is open). A new game shows up in everyone's list with an **Install** button. Anyone can download what you publish.

Leave **Set as a pre-release** ticked. It keeps the game from replacing the other Redcrow apps as the repository's latest release.

## What an update does to files

| File | What happens |
| --- | --- |
| Came with the game | Replaced, or removed if the new version doesn't have it |
| Made while playing | Kept, unless the new version has a file with the same name |
| In a `save`, `saves`, `saved`, `savegames` or `savedata` folder, or ending in `.sav` or `.save` | Always kept, even if the update has its own copy |

Games made as web pages keep what they save in the browser's storage too. The new version is unpacked next to the old one and swapped in at the end, so a failed update or a power cut leaves the old version working.

## Which games work

Windows programs (`.exe`), web games (`.html`), `.bat` files and Python games (`.py`, needs Python on the PC). The launcher finds what to start by itself; **⋯ → Choose what starts it** changes it. A game can also say so in a `launcher.json` next to its files:

```json
{ "name": "Dusk Watch", "entry": "DuskWatch.exe" }
```

A picture called `cover.png` or `cover.jpg` in the game's folder becomes its cover.

## Working on the launcher

```
npm install
npm start
npm test            the part that touches files
npm run test:app    the whole app, needs Playwright
npm run dist        makes dist/Redcrow-Games-Setup.exe on Windows
```

GitHub builds the installer on every change (`.github/workflows/launcher.yml`). When a new `version` in `package.json` reaches `main`, it is published as `launcher-v<version>` and the launcher offers it to everyone.

Games are in `%LOCALAPPDATA%\Redcrow Games\games`, settings in `%APPDATA%\Redcrow Games`.
