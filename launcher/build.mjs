// Builds the launcher's installer:  node launcher/build.mjs
// Prints the block that goes into site/apps.json, which is what tells every installed launcher about the new version.
// For testing: --fast (bigger file, quicker build), --out=folder, --version=1.0.1, --updates=http://127.0.0.1:8080
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const opt = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, "").split(/=(.*)/s)));
const here = import.meta.dirname, out = path.resolve(opt.out ?? path.join(here, "dist"));
// already on this PC from the earlier Launch project: Electron, the installer compiler, and two packages
const electron = process.env.LAUNCHER_ELECTRON ?? "C:/+Codex/Launch", nsis = process.env.LAUNCHER_NSIS ?? "C:/+Codex/Duskwatch/.work/launch-setup/nsis/makensis.exe";
const packages = createRequire(process.env.LAUNCHER_PACKAGES ?? "C:/+Codex/Duskwatch/Launch-Project/package.json");
const load = name => import(pathToFileURL(packages.resolve(name)).href);
const { createPackage } = await load("@electron/asar"), ResEdit = await load("resedit");

const runtime = ["LICENSE", "LICENSES.chromium.html", "version", "chrome_100_percent.pak", "chrome_200_percent.pak", "d3dcompiler_47.dll", "dxcompiler.dll", "electron_wer.dll", "ffmpeg.dll",
  "icudtl.dat", "resources.pak", "snapshot_blob.bin", "v8_context_snapshot.bin", "vk_swiftshader_icd.json", "vk_swiftshader.dll", "vulkan-1.dll", "locales/en-US.pak"];
const exe = "Cloakz Launcher.exe", files = path.join(out, "files"), source = path.join(out, "app");
for (const d of [files, source]) fs.rmSync(d, { recursive: true, force: true });
fs.cpSync(path.join(here, "app"), source, { recursive: true });
const pkg = JSON.parse(fs.readFileSync(path.join(source, "package.json"), "utf8"));
pkg.version = opt.version ?? pkg.version; pkg.updates = opt.updates ?? pkg.updates;
fs.writeFileSync(path.join(source, "package.json"), JSON.stringify(pkg, null, 2));

for (const f of runtime) { fs.mkdirSync(path.dirname(path.join(files, f)), { recursive: true }); fs.copyFileSync(path.join(electron, f), path.join(files, f)); }
fs.mkdirSync(path.join(files, "resources"), { recursive: true });
await createPackage(source, path.join(files, "resources/app.asar"));

// the program: Electron with the launcher's name, version and icon
const pe = ResEdit.NtExecutable.from(fs.readFileSync(path.join(electron, "Launch.exe")), { ignoreCert: true }), res = ResEdit.NtExecutableResource.from(pe);
const icon = path.join(here, "icon.ico"), group = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)[0];
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, ResEdit.Data.IconFile.from(fs.readFileSync(icon)).icons.map(i => i.data));
const info = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0], [a, b, c] = pkg.version.split(".").map(Number);
info.setFileVersion(a, b, c, 0); info.setProductVersion(a, b, c, 0);
for (const lang of info.getAllLanguagesForStringValues()) info.setStringValues(lang, { ProductName: pkg.productName, FileDescription: pkg.productName, CompanyName: "Cloakz", LegalCopyright: "Cloakz", InternalName: pkg.productName, OriginalFilename: exe, FileVersion: pkg.version, ProductVersion: pkg.version });
info.outputToResourceEntries(res.entries); res.outputResource(pe);
fs.writeFileSync(path.join(files, exe), Buffer.from(pe.generate()));

const all = [...runtime, "resources/app.asar", exe], win = f => f.replaceAll("/", "\\"), payload = path.join(out, "payload.nsh");
const add = all.flatMap(f => [`SetOutPath "$INSTDIR${path.dirname(f) === "." ? "" : "\\" + path.dirname(f)}"`, `File "${win(path.join(files, f))}"`]);
fs.writeFileSync(payload, ["!macro AddFiles", ...add, "!macroend", "!macro RemoveFiles", ...all.map(f => `Delete "$INSTDIR\\${win(f)}"`), "!macroend", ""].join("\r\n"));
const setup = path.join(out, "Cloakz-Launcher-Setup.exe"), kb = Math.ceil(all.reduce((n, f) => n + fs.statSync(path.join(files, f)).size, 0) / 1024);
const defs = { PACK: "fast" in opt ? "zlib" : "lzma", PAYLOAD: payload, SETUP: setup, VERSION: pkg.version, ICON: icon, SIZE_KB: kb };
execFileSync(nsis, ["/V2", "/INPUTCHARSET", "UTF8", ...Object.entries(defs).map(([k, v]) => `/D${k}=${v}`), path.join(here, "setup.nsi")], { stdio: "inherit" });

const made = fs.readFileSync(setup);
console.log(JSON.stringify({ version: pkg.version, file: path.basename(setup), size: made.length, sha256: createHash("sha256").update(made).digest("hex") }, null, 1));
