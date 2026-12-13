# Publishing py-ard to the VS Code Marketplace: checklist

Status as of 2026-12-13. Items marked **(decide)** need your choice; the rest are mechanical once decided.

## 1. Accounts and identity

- [x] Publisher ID: `Balage1551`. Create it at <https://marketplace.visualstudio.com/manage> (sign in with a Microsoft
      account). `packages/vscode-ext/package.json` currently says `"publisher": "py-ard"`; it must match the ID you
      create, and the ID cannot be changed later. The extension ID becomes `<publisher>.py-ard-vscode`.
- [ ] **(decide)** Extension `name` (`py-ard-vscode`) and `displayName` (`py-ard: Python for Arduino`). The display
      name must be unique on the Marketplace; check by searching it there first.
- [ ] Optional: verify a domain for the publisher (blue check mark), under the publisher's settings.
- [ ] **How to authenticate.** Azure DevOps global Personal Access Tokens were retired on 2026-12-01, so the old
      `vsce login` + PAT recipe in many tutorials no longer works. Choose one:
  - First release by hand (simplest): `npm run package`, then **New extension → Visual Studio Code** on the
    manage page and upload the `.vsix`. Later versions: **Update** on the same page.
  - Automated: GitHub Actions with Marketplace **Trusted Publishing** (no stored secret), or
    `vsce publish --azure-credential` with a Microsoft Entra ID login (vsce ≥ 2.26.1; this repo has 4.x).

## 2. Legal

- [x] License: MIT (repo root and packages/vscode-ext). Was: `package.json` says `"license": "UNLICENSED"` and the package script passes
      `--skip-license`. Pick one (MIT is the usual choice for VS Code extensions), add `LICENSE` to the repo root
      and to `packages/vscode-ext/`, set `"license"`, and remove `--skip-license`.
- [x] **Arduino trademark.** Disclaimer added to the extension README. "Arduino" is a registered trademark. "… for Arduino" is the form Arduino's trademark
      policy tolerates for compatible tools; don't use their logo, and add a line to the README such as
      "py-ard is not affiliated with or endorsed by Arduino SA."
- [ ] **Elegoo material.** `examples-c/` (Elegoo's lesson code and library ZIPs) and `libs/` are not in the `.vsix`
      (see `.vscodeignore`), but they would be public if you publish the repository. Check Elegoo's terms and each
      library's license before pushing them to a public repo, or keep them out of it (and out of `examples-py`
      if the ports count as derived work).
- [x] Privacy: py-ard sends no telemetry (stated in the README). Say so in the README; nothing else is needed.

## 3. Manifest (`packages/vscode-ext/package.json`)

- [x] Remove `"private": true`.
- [x] Add `"repository"`, `"bugs"`, `"homepage"` (needs a public repo, e.g. on GitHub), then remove
      `--allow-missing-repository` from the `package` script. Without a repository, relative image links in the
      README break on the Marketplace.
- [x] Add `"icon": "images/icon.png"` (original artwork, source in images/icon.svg): 128×128 PNG (256×256 looks better on high-DPI), not SVG. `.vscodeignore`
      excludes everything not listed, so add `!images/icon.png` to it.
- [x] Add `"keywords"` (max 30), e.g. `arduino`, `python`, `transpiler`, `microcontroller`, `avr`, `education`,
      `arduino-cli`.
- [x] Categories: added `"Education"` next to `"Programming Languages"`.
- [ ] Optional: `"galleryBanner": { "color": "#…", "theme": "dark" }`, `"pricing": "Free"`, `"qna": "marketplace"`
      or a link to GitHub discussions.
- [ ] `engines.vscode` is `^1.109.0`: fine, but users on older VS Code can't install it. Keep `@types/vscode` in step.
- [x] Bump `version` (0.2.0) (suggest 0.2.0 for the settings work) and date the "Unreleased" CHANGELOG entry.
- [ ] Optional: publish the first build as pre-release (`vsce package --pre-release`) to get feedback.

## 4. README (the Marketplace page)

- [ ] Screenshots or a short GIF: editing a `.ard.py` with completion, an error underlined on the Python line,
      the Compile/Upload buttons, the board/port status bar. Use https URLs or repository-relative paths.
- [x] A "Getting started" section: install arduino-cli (Windows/macOS/Linux), `arduino-cli core install arduino:avr`,
      install the Python extension, create `Blink/Blink.ard.py`, click Compile.
- [ ] Link to a language reference for the Python subset (what is supported, `byref`, type annotations).
- [x] The settings table and Restricted Mode note (done in this change).
- [x] The trademark disclaimer and "no telemetry" line.

## 5. Testing before release

- [ ] Install the `.vsix` into a clean VS Code profile (`code --profile test --install-extension …`) on Windows.
- [ ] macOS and Linux: arduino-cli lookup (`/opt/homebrew/bin`, `/usr/local/bin`), port names
      (`/dev/ttyACM0`, `/dev/cu.usbmodem…`), serial monitor terminal, Linux `dialout` group permission
      (mention it in the README troubleshooting).
- [ ] The new settings by hand: a non-default `arduinoCliConfigFile`, `libraryPaths` with a project-local library
      (compile + stubs), `stubsPath` other than `typings` (Pylance picks up `python.analysis.stubPath`),
      `buildPath`, `compileExtraArgs: ["--verbose"]`, and a folder opened in Restricted Mode.
- [ ] Without the Python extension installed: py-ard still compiles/uploads; Add Stubs still writes files.
- [x] `npx vsce ls` shows only `package.json`, `README.md`, `CHANGELOG.md`, `LICENSE`, `dist/extension.js`,
      `stubs/*.pyi` and the icon.

## 6. Optional: Open VSX (VSCodium, Cursor, Windsurf, Gitpod…)

- [ ] Eclipse account, sign the Open VSX publisher agreement, create the namespace (`npx ovsx create-namespace
      <publisher>`), then `npx ovsx publish <file>.vsix -p <token>`. Same `.vsix` file.

## 7. After publishing

- [ ] Update `install/INSTALL.md`: the extension can now be installed from the Marketplace
      (`code --install-extension <publisher>.py-ard-vscode`) instead of from the `.vsix`.
- [x] CI (GitHub Actions): `.github/workflows/ci.yml` builds, type-checks and tests on every push and pull request
      (Ubuntu and Windows) and keeps the `.vsix` as a downloadable artifact.
- [x] Release workflow: `.github/workflows/release.yml` publishes on a version tag (see below).
- [ ] One-time: create the Trusted Publishing policy (below) after the first manual upload.

## Releasing a new version (automated)

One-time setup, after the extension exists on the Marketplace (the first upload is manual):

1. <https://marketplace.visualstudio.com/manage/publishers/Balage1551> → **Trusted Publishing** → **Create**.
2. Provider GitHub, repository owner `balage1551`, repository `py-ard-vc`, workflow file `release.yml`.
   Leave the environment empty (the workflow uses none).

Each release:

1. Set `"version"` in `packages/vscode-ext/package.json` (e.g. `0.3.0`) and add a dated `## 0.3.0 — <date>`
   entry to `packages/vscode-ext/CHANGELOG.md`. Commit and push.
2. Tag and push the tag:
   ```powershell
   git tag v0.3.0
   git push origin v0.3.0
   ```
3. The **Release** workflow checks that the tag matches the version, builds, tests, publishes to the Marketplace
   (`vsce publish --oidc`, no stored token) and creates a GitHub release with the `.vsix` attached.
   Watch it under the repository's **Actions** tab. A version that is already on the Marketplace is skipped,
   so re-running a failed workflow is safe.
