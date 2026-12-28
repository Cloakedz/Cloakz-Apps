<p align="center">
  <img src=".github/redcrow/crow.png?v=5" width="300" alt="Redcrow">
</p>

<h1 align="center">Redcrow</h1>

<p align="center">Apps for Windows 10 and 11.<br>
<a href="https://redcrows.app"><b>redcrows.app</b></a></p>

## Download

Every app has its own installer:

| App | What it does | Download |
| --- | --- | --- |
| **Dusk** | Your gaming command deck. | [Dusk-Setup.exe](https://redcrows.app/dl/Dusk-Setup.exe) |
| **Blackwall** | A fast web browser. | [Blackwall-Setup.exe](https://redcrows.app/dl/Blackwall-Setup.exe) |
| **Afterimage** | Edit your clips and your images in one app, with OBS instant replay that works with anti-cheat games. | [Afterimage-Setup.exe](https://redcrows.app/dl/Afterimage-Setup.exe) |
| **Relic** | Keeps your Downloads folder sorted by itself, and backs up your game saves and settings so nothing is lost. | [Relic-Setup.exe](https://redcrows.app/dl/Relic-Setup.exe) |

All of them install for your Windows user only, so no admin is needed. Windows may show "Windows protected your PC" the first time, because the installers aren't code-signed: click **More info → Run anyway**.

## The apps

<table>
<tr>
<td width="120" align="center"><img src=".github/redcrow/dusk.png?v=9" width="88" alt="Dusk logo"></td>
<td><h3>Dusk</h3>Your gaming command deck. Every game and modlist in one place, with music, ranked stats and your Discord call up top.<br><br><a href="https://redcrows.app/dl/Dusk-Setup.exe"><b>⬇ Download Dusk</b></a> &nbsp;·&nbsp; version 3.2.0</td>
</tr>
<tr>
<td width="120" align="center"><img src=".github/redcrow/blackwall.png?v=9" width="88" alt="Blackwall logo"></td>
<td><h3>Blackwall</h3>A fast web browser. Ads and trackers are blocked before they load, and streaming sites play like they should.<br><br><a href="https://redcrows.app/dl/Blackwall-Setup.exe"><b>⬇ Download Blackwall</b></a> &nbsp;·&nbsp; version 1.8.0</td>
</tr>
<tr>
<td width="120" align="center"><img src=".github/redcrow/afterimage.png?v=9" width="88" alt="Afterimage logo"></td>
<td><h3>Afterimage</h3>Edit your clips and your images in one app. Video, Image and Clips tabs: instant replay through OBS that works with anti-cheat games and in fullscreen (with a live preview and a screen pill to pick what gets recorded), one-click crops for TikTok and YouTube, Photoshop .psd files and a thumbnail maker.<br><br><a href="https://redcrows.app/dl/Afterimage-Setup.exe"><b>⬇ Download Afterimage</b></a> &nbsp;·&nbsp; version 2.6.0</td>
</tr>
<tr>
<td width="120" align="center"><img src=".github/redcrow/relic.png?v=9" width="88" alt="Relic logo"></td>
<td><h3>Relic</h3>Keeps your Downloads folder sorted by itself, and backs up your game saves and settings so nothing is lost.<br><br><a href="https://redcrows.app/dl/Relic-Setup.exe"><b>⬇ Download Relic</b></a> &nbsp;·&nbsp; version 2.3.0</td>
</tr>
</table>

## Your data stays on your PC

Settings, sign-ins, notes, play stats and game saves stay in your own `%APPDATA%` folder. Nothing personal is in this repository, and updates only replace the app files, never your settings. Secrets are encrypted with Windows' own per-user protection.

## Updates

Every app checks for a new version by itself, downloads it quietly and installs it when you close the app (or the next time you open it). Your settings and sign-ins are never touched.

## Credits

- Retro games in Dusk play your own game files with [EmulatorJS](https://github.com/EmulatorJS/EmulatorJS) (GPL-3.0, see `emu/LICENSE-EmulatorJS.txt`). No games are included. Game identification uses the [libretro database](https://github.com/libretro/libretro-database).
- Mic noise suppression uses an RNNoise model from [rnnoise-models](https://github.com/GregorR/rnnoise-models) (`noise-model.rnnn`).
