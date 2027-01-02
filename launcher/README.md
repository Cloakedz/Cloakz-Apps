# Cloakz Launcher

One Windows app that installs, updates and starts the Cloakz games. It is on [cloakz.dev](https://cloakz.dev/).

## Add a game

Make a public repository on the Cloakedz account. It shows up in everyone's launcher by itself.

- **README:** the first heading is the name, the first paragraph is the description, the first picture is the art. A picture used as the heading becomes the logo.
- **Release:** attach the game as a `.zip` with `Windows` in its name, for example `MyGame-Windows.zip`. Until there is one, the launcher says "Coming soon".
- **Bigger than 2 GB:** GitHub takes at most 2 GB a file, so split the zip: `MyGame-Windows.zip.001`, `.002` and so on. The launcher puts them together.
- **Update:** publish a new release with a new tag. Players get an Update button.

The launcher starts the `.exe` nearest the top of the zip. If that's the wrong one, or the game needs options, put a `launcher.json` at the top of the zip:

```json
{ "run": "Game/My Game.exe", "args": ["-windowed"] }
```

Repositories that aren't games go in `skip`, and more GitHub accounts go in `accounts`, both at the top of `app/games.js`.

## Update the launcher

It updates like Dusk: it reads cloakz.dev/apps.json, downloads the new installer quietly, checks it, and installs it when the launcher closes. The installer itself is on this repository's releases, and `cloakz/public/_redirects` points cloakz.dev/dl/ at it.

1. Raise `version` in `app/package.json`.
2. Run `node --test launcher/test.mjs`, then `node launcher/build.mjs`.
3. Put the printed version, size and sha256 in `cloakz/public/apps.json`, and the version in `cloakz/public/_redirects`.
4. Push the installer on the `launcher-release` branch (see `.github/workflows/launcher.yml`) and wait for the release.
5. Push to `main`. Installed launchers update themselves from then on.

Games are kept in `%LOCALAPPDATA%\Cloakz\Launcher\Games`. The background art is by Raphael Hatencia, CC BY 4.0 (`app/sky/credits.txt`).
