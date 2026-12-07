# Desktop installers, signing, and updates for SecureVault

> **Note (2026-12-08):** this research predates the rewrite. The Go sidecar and the `safeStorage` key are gone ([ADR 0001](../adr/0001-vault-in-electron-main-process.md), [ADR 0002](../adr/0002-password-derived-vault-key.md)), so the sections on signing and placing the sidecar, per-architecture macOS builds and backing up `Local State` no longer apply. The advice on electron-builder, Windows and macOS signing, Linux formats and auto-update still holds.

Research date: 2026-12-06. Scope: the Electron app in `desktop/` (Electron 45.6.1, electron-builder 26.18.x, Go sidecar built with `CGO_ENABLED=0`, vault key wrapped by `safeStorage`). Every claim links to a primary source. Items marked **unverified** could not be confirmed from a primary source. Prices show the date they were checked.

## Summary and recommendation

- **Keep electron-builder.** The existing `desktop/electron-builder.yml` already covers every target, the sidecar, and the fuses. Electron Forge has no AppImage maker and no Linux auto-update story, so switching buys nothing for this app.
- **Windows:** keep the assisted, per-user NSIS installer. It is the only Windows target that electron-updater can update. Avoid MSIX for direct download: uninstalling an MSIX package deletes redirected AppData writes, which would include the vault.
- **Windows signing:** Azure Artifact Signing ($9.99/month) is the cheapest option, but Public Trust certificates for **individuals are limited to the US and Canada**, and for organizations to a short country list that does not include Bangladesh. An owner in Bangladesh would need an OV certificate on an HSM or cloud HSM (roughly $150 to $500/year), or the Microsoft Store, which signs MSIX packages for free.
- **macOS:** signing and notarization need the Apple Developer Program ($99/year) and a Mac. Unsigned apps can still be opened on macOS 15+, but only through System Settings, not the old Control-click route.
- **Linux:** ship AppImage plus deb. The deb installs an AppArmor profile that keeps the Chromium sandbox working on Ubuntu 24.04+. The AppImage may fall back to `--no-sandbox` on those systems.
- **The biggest risk is not the installer, it is the key.** `safeStorage` ties `vault-key.bin` to OS state that the README does not mention: on Windows the DPAPI-wrapped master key lives in Electron's `Local State` file in `userData`, and on macOS the Keychain item's access is tied to the app's code signature. Back up `Local State` too, pick a signing identity before the first real user, never change `appId` or `productName`, and add a recovery export before inviting anyone to store real data.
- **Recommended path:** Phase 1 unsigned local builds for personal testing (cost $0). Phase 2 macOS signing and notarization plus a Windows signing route chosen by country eligibility. Phase 3 auto-update through GitHub Releases with electron-updater, only after signing is in place.

## 1. electron-builder vs Electron Forge

**What the repo has today.** `desktop/electron-builder.yml` defines NSIS, DMG plus zip, AppImage plus deb, `hardenedRuntime: true`, `extraResources` for `build/bin` (the Go sidecar) and `../frontend/dist`, and all fuses including `enableEmbeddedAsarIntegrityValidation` and `onlyLoadAppFromAsar`.

**Current versions (npm registry, checked 2026-12-06).** electron-builder stable is 26.18.1 (dist-tag `v26`, 2026-10-26); `latest` still points to 26.18.0; 27.0.0 is in alpha (`27.0.0-alpha.17`, 2026-12-06). electron-updater stable is 6.8.12, with 7.0.0 in alpha. Electron `latest` is 45.6.1. Electron Forge CLI is 8.0.1. Source: [npm registry for electron-builder](https://registry.npmjs.org/electron-builder), [GitHub releases](https://github.com/electron-userland/electron-builder/releases).

**Forge in brief.** Forge says it "focuses on combining existing first-party tools into a single build pipeline," while electron-builder "rewrites its own in-house logic for most build tasks" ([Why Electron Forge](https://www.electronforge.io/core-concepts/why-electron-forge)). Forge's makers are AppX, deb, DMG, Flatpak, MSIX, pkg, RPM, Snapcraft, Squirrel.Windows, WiX MSI and ZIP. There is **no AppImage maker** ([Forge docs index](https://www.electronforge.io/llms.txt)). Forge flips fuses with `@electron-forge/plugin-fuses` ([Electron fuses docs](https://www.electronjs.org/docs/latest/tutorial/fuses)). Forge's update guide covers update.electronjs.org, S3 static storage and self-hosted servers, and says nothing about Linux ([Forge auto-update](https://www.electronforge.io/advanced/auto-update)).

**electron-builder in brief.** electron-updater supports DMG (zip required), NSIS, and on Linux AppImage, DEB, Pacman and RPM. "Squirrel.Windows is not supported" ([electron-builder v26 auto-update](https://www.electron.build/v26/docs/features/auto-update)). Fuses are already configured in YAML.

**Verdict.** Not worth switching. Forge would mean rewriting the config, losing AppImage, and replacing electron-updater with Squirrel-based updating (Squirrel.Windows on Windows, nothing built in on Linux, per [Electron autoUpdater](https://www.electronjs.org/docs/latest/api/auto-updater)). The one Forge advantage, first-party tooling, does not matter here because electron-builder already bundles `@electron/osx-sign`, `@electron/notarize` and `@electron/universal` (app-builder-lib 26.18.1 `package.json`, from the [npm tarball](https://registry.npmjs.org/app-builder-lib/26.18.1)).

**Watch for v27.** The next-version docs say v27 Ed25519-signs the `latest*.yml` update metadata and that "publishing a build that emits update metadata fails unless a signing key resolves"; `updateManifest: false` is the only opt-out ([electron-builder security page, v27](https://www.electron.build/docs/features/security/)). v27 also fails closed on Windows when no `publisherName` is set. Stay on 26.x until 27 is stable, then plan the upgrade together with Phase 3.

## 2. Windows

### Installer formats

| Format | electron-builder target | electron-updater support | Notes |
|---|---|---|---|
| NSIS (assisted) | `nsis` | Yes, the only Windows target | Already configured |
| MSI | `msi` | No | [v26 win options](https://www.electron.build/v26/docs/win) list it, no updater |
| MSIX / AppX | `appx` | No (Store or App Installer updates instead) | "AppX package can be built only on Windows 10" ([v26 win](https://www.electron.build/v26/docs/win)) |
| Squirrel.Windows | `squirrel` | No | Needs `electron-builder-squirrel-windows` ([v26 win](https://www.electron.build/v26/docs/win)) |

Sources for updater support: [v26 auto-update](https://www.electron.build/v26/docs/features/auto-update).

**MSIX data-loss risk.** For packaged apps on Windows 10 1903 and later, new files under `AppData` "are written to a private per-user, per-app location," and on uninstall Windows removes "any redirected writes to `AppData`" ([Microsoft Learn, packaged desktop apps](https://learn.microsoft.com/en-us/windows/msix/desktop/desktop-to-uwp-behind-the-scenes)). SecureVault's `vault.db`, `vault-key.bin` and `Local State` live in `userData` under AppData, so uninstalling an MSIX build would delete the vault. Do not use MSIX unless the data directory moves or the risk is accepted and documented.

**Per-user vs per-machine.** The current config (`oneClick: false`, `perMachine: false`) gives an assisted installer that offers a per-user or per-machine choice only when `perMachine` is set; with `perMachine: false` it installs per-user. `packElevateHelper` is "required for electron-updater if per-machine installer used" ([v26 NSIS](https://www.electron.build/v26/docs/nsis)). Per-user avoids UAC prompts on install and update, which suits a single-user vault. `deleteAppDataOnUninstall` defaults to `false` and only applies to one-click installers ([v26 NSIS](https://www.electron.build/v26/docs/nsis)), so uninstall keeps the vault today. Keep it that way.

### Signing options and costs

| Option | Cost (checked 2026-12-06) | Who can get it | SmartScreen |
|---|---|---|---|
| Unsigned | $0 | Anyone | "Windows protected your PC"; user must click Run anyway; reputation restarts with every version ([SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)) |
| Azure Artifact Signing, Basic | $9.99/month, 5,000 signatures, $0.005 per extra ([SKU page](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-change-sku), cached copy dated 2026-11-28) | Public Trust: organizations in US, Canada, EU, UK, Australia, New Zealand, Japan, South Korea, Singapore, Switzerland, Norway, Israel; **individuals only in US or Canada** ([quickstart](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart)) | Warning until reputation builds; publisher name shown |
| Azure Artifact Signing, Premium | $99.99/month, 100,000 signatures ([SKU page](https://learn.microsoft.com/en-us/azure/artifact-signing/how-to-change-sku)) | Same | Same |
| OV certificate | $150 to $300/year ([code signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)); the MSIX page quotes $300 to $500/year ([MSIX signing](https://learn.microsoft.com/en-us/windows/msix/package/signing-package-overview)) | Any country, through a commercial CA | "Functionally equivalent to Azure Artifact Signing for SmartScreen purposes" ([code signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)) |
| EV certificate | $400+/year ([code signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)) | Organizations | "EV certificates no longer bypass SmartScreen" ([SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)) |
| Microsoft Store (MSIX) | Free; individual registration fee waived via the new flow, "available in nearly 200 markets" ([free individual registration](https://learn.microsoft.com/en-us/windows/apps/publish/whats-new-individual-developer)) | Individuals with government ID and selfie | No SmartScreen warning for Store installs ([SmartScreen reputation](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)) |

**Bangladesh.** Bangladesh is not in the Artifact Signing Public Trust list for individuals or organizations ([quickstart](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart)). Microsoft's own advice for developers outside the eligible regions is an OV certificate ([code signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)). Whether Bangladesh is one of the Store's "nearly 200 markets" is **unverified**; the page lists none. Private Trust certificates have no geographic limit but are not trusted by default on users' machines, so they do not help public distribution.

**HSM requirement.** The CA/B Forum Code Signing Baseline Requirements say "CAs SHALL ensure that the Subscriber's Private Key is generated, stored, and used in a suitable Hardware Crypto Module," effective June 1, 2023, and that certificates issued on or after March 1, 2026 must not exceed 460 days validity ([CSBR v3.11.0](https://cabforum.org/working-groups/code-signing/requirements/)). So an OV certificate now means a USB token or a CA cloud HSM, and renewal at least every ~15 months. Microsoft states the same HSM rule ([code signing options](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/code-signing-options)). Note: Electron's code signing page still says "Since June 2023, Microsoft has required EV" ([Electron code signing](https://www.electronjs.org/docs/latest/tutorial/code-signing)); Microsoft's own pages treat OV and EV as equivalent for SmartScreen, so treat the Electron wording as outdated.

**How electron-builder 26 signs.** `win.azureSignOptions` takes `publisherName`, `endpoint`, `certificateProfileName`, `codeSigningAccountName`, with `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET` in the environment ([v26 Windows signing](https://www.electron.build/v26/docs/features/code-signing/code-signing-win)). In v26 the Azure path runs the `Invoke-TrustedSigning` PowerShell module; whether that works from a non-Windows host in v26 is **unverified** (the v27 docs say Azure signing "works on any OS," [v27 Windows signing](https://www.electron.build/docs/features/code-signing/code-signing-win)). For OV on a hardware token, v26 documents certificate-store lookups (`certificateSubjectName`, `certificateSha1`) that need Windows ([v26 Windows signing](https://www.electron.build/v26/docs/features/code-signing/code-signing-win)).

**Signing the Go sidecar.** In app-builder-lib 26.18.1, `shouldSignFile` returns true for any file ending in `.exe`, and `createTransformerForExtraFiles` signs matching files as `extraResources` and `extraFiles` are copied (`out/winPackager.js` and `out/platformPackager.js` in the [26.18.1 tarball](https://registry.npmjs.org/app-builder-lib/26.18.1)). So `resources/bin/securevault-server.exe` is signed automatically once signing is configured. No extra config is needed; verify after the first signed build with `Get-AuthenticodeSignature`.

## 3. macOS

**Requirements.** Notarization requires signing every executable, a "Developer ID" certificate, the Hardened Runtime "for your app and command line targets," a secure timestamp, and no `get-task-allow` entitlement. Since macOS 10.15, software "distributed with Developer ID must be notarized" ([Apple: Notarizing macOS software](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)). The Apple Developer Program costs **$99 USD per membership year** (checked 2026-12-06, [What's included](https://developer.apple.com/programs/whats-included/)). Whether enrollment is open from Bangladesh is **unverified**: Apple says enrollment "may not be supported in certain regions" without listing them ([Apple Developer app enrollment](https://developer.apple.com/help/account/membership/enrolling-in-the-app/)).

**Unsigned apps on current macOS.** "In macOS Sequoia, users will no longer be able to Control-click to override Gatekeeper... They'll need to visit System Settings > Privacy & Security" ([Apple developer news, Aug 2024](https://developer.apple.com/news/?id=saqachfa)). Unsigned builds still work for personal testing, with that extra step.

**Entitlements.** electron-builder 26 signs through `@electron/osx-sign` 1.3.3. Its default `default.darwin.plist` grants `allow-jit` plus camera, microphone, Bluetooth, USB, location, photos and print (inspected in the [@electron/osx-sign package](https://registry.npmjs.org/@electron%2Fosx-sign)). SecureVault needs none of the device or personal-information entitlements. Ship a minimal `desktop/build/entitlements.mac.plist` with only `com.apple.security.cs.allow-jit` (V8 needs JIT under hardened runtime; Apple names `allow-jit` as the entitlement for "a JavaScript engine," [notarization page](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)), and a matching `entitlements.mac.inherit.plist`. Electron-builder reads `entitlements` and `entitlementsInherit` from `mac` ([v26 mac options](https://www.electron.build/v26/docs/mac)). Whether the pure-Go sidecar needs any entitlement under hardened runtime is **unverified**; Go does not JIT, so none is expected. Test it.

**Is the sidecar signed?** Yes. `@electron/osx-sign` walks the whole `Contents` directory and signs every file that `isBinaryFile` matches, including `Contents/Resources/bin/securevault-server` (`walk` in `dist/util.js`, [@electron/osx-sign 2.7.2](https://registry.npmjs.org/@electron%2Fosx-sign); the 1.3.3 `walkAsync` used by electron-builder 26 uses the same `isBinaryFile` logic). `mac.binaries` exists for "extra binaries that need to be signed" if this ever changes ([v26 mac options](https://www.electron.build/v26/docs/mac)).

**Where the sidecar should live.** Apple's table puts "help app, helper tool" in `Contents/MacOS/` or `Contents/Helpers/`, and resources (everything that is not code) in `Contents/Resources/`. It warns that "incorrectly placed code might work during day-to-day development, but might cause problems during notarization" ([Apple: Placing content in a bundle](https://developer.apple.com/documentation/bundleresources/placing-content-in-a-bundle)). Today the sidecar ships via `extraResources` to `Contents/Resources/bin`. Recommendation: on macOS only, ship it with `mac.extraFiles` to `MacOS/` (electron-builder's `extraFiles` copies into the app's `Contents` directory, [v26 mac options](https://www.electron.build/v26/docs/mac)) and update `backendBinary()` in `desktop/src/main.js` to look in `path.join(process.resourcesPath, '..', 'MacOS')` on darwin. Keep Windows and Linux unchanged.

**Universal vs separate builds.** electron-builder builds both arches and merges them with `lipo`; a single-arch Mach-O that is identical in both builds fails "unless `x64ArchFiles` matches it" ([electron-builder architecture](https://www.electron.build/docs/architecture/)). `scripts/build-backend.mjs` builds one sidecar for one `GOARCH` into one folder, so a universal build would copy the same single-arch binary into both halves and fail or ship the wrong arch. Two options:
1. **Separate `arm64` and `x64` DMGs** (simplest). Run `build:backend` with `GOARCH` per arch before each `electron-builder --arm64` / `--x64` run, or use `${arch}` in the `extraResources` source path. electron-builder supports `${arch}` "in the file patterns" ([v26 file patterns](https://www.electron.build/v26/docs/file-patterns)); whether that macro expands inside `extraResources.from` is **unverified**, test it.
2. **Universal app.** Build `darwin/amd64` and `darwin/arm64`, merge them with `lipo -create` into one fat binary, then let `@electron/universal` see an identical fat file in both halves. That identical fat binaries pass the merge is **unverified**.

**Building and notarizing off a Mac.** electron-builder: macOS code signing "works only on macOS" and this "Cannot be fixed" ([multi-platform build](https://www.electron.build/docs/features/multi-platform-build/)). `notarytool` and `stapler` ship with Xcode; Apple also offers a Notary REST API ([Apple: Notarizing macOS software](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)). Third-party tools that sign and notarize from Linux exist but were not evaluated (**unverified**). Plan on a Mac, local or CI, for every macOS release. Whether an unsigned DMG can be built on Linux with electron-builder 26 is **unverified**.

## 4. safeStorage across updates and signing identities (critical)

### What the docs say

- macOS: keys are stored in Keychain "in a way that prevents other applications from loading them without user override." The app "should be code signed for safeStorage to behave consistently," otherwise Keychain may "re-prompt the user for permission on every update" ([Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)).
- Windows: DPAPI; content is "protected from other users on the same machine, but not from other apps running in the same userspace" ([Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)).
- Linux: kwallet, kwallet5, kwallet6 or gnome-libsecret; with no store, a "hardcoded plaintext password" (`basic_text`). Under Flatpak the async API prefers `org.freedesktop.portal.Secret` ([Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage)). `keystore.js` already refuses `basic_text`.
- `decryptStringAsync` returns `shouldReEncrypt` when "the key has been rotated"; `keystore.js` already rewraps. The sync API is removed in Electron 46; the code already uses the async API.

### How macOS decides "same app"

Apple: "Unsigned code has no DR. Ad hoc signed code... has a DR but it's tied to that specific version of the code. In both cases macOS can't reliably track the identity of the code." A Developer ID DR checks the signing identifier and Team ID, so a new version signed by the same team satisfies the old DR. A development-signed build and a Developer ID build do **not** satisfy each other's DR ([TN3127](https://developer.apple.com/documentation/technotes/tn3127-inside-code-signing-requirements.md)). TN3127 also names unexpected keychain authorization alerts as a symptom.

In Electron issue [#43233](https://github.com/electron/electron/issues/43233), a maintainer states the keychain ACL is based on bundle ID and Team ID "by default," and commenters report the item is named after the app name. This is a GitHub issue, not reference documentation, so treat the naming detail as **unverified**.

### What this means for SecureVault

| Scenario | Effect on `vault-key.bin` |
|---|---|
| macOS, unsigned or ad-hoc build updated to a new version | Keychain prompt on launch. "Always Allow" with the login password restores access. "Deny" makes `decryptStringAsync` fail, and the app stops with `KeystoreError`. The key is not destroyed. |
| macOS, unsigned to Developer ID, or Team ID change | Same prompt once. |
| macOS, Keychain item deleted, or `productName`/`appId` changed | **Unverified but likely**: Electron looks for a different item or finds none and creates a new key. The old wrapped key can no longer be unwrapped. `keystore.js` refuses to mint a new key while `vault.db` exists, so this fails loudly, but the data is unreadable until the item is restored. |
| Windows, normal update | No change. The DPAPI-wrapped key is per user. |
| Windows, `Local State` lost or corrupted | Chromium stores its DPAPI-wrapped key in Local State under `os_crypt.encrypted_key`, and if decryption fails `Init` "generates a new key" ([os_crypt_win.cc](https://chromium.googlesource.com/chromium/src.git/+/main/components/os_crypt/sync/os_crypt_win.cc)). The async provider reads the same pref ([dpapi_key_provider.h](https://chromium.googlesource.com/chromium/src.git/+/HEAD/components/os_crypt/async/browser/dpapi_key_provider.h)). That Electron uses `userData/Local State` for this is inferred from Chromium's design (**unverified** in Electron docs). Losing it makes `vault-key.bin` unreadable. |
| Windows, MSIX uninstall | AppData writes removed, vault gone (section 2). |
| Linux, switching backend (for example deb with GNOME Keyring to Flatpak with the portal, or KWallet to libsecret) | **Unverified but likely**: a different provider has a different key, so unwrap fails. |
| Any OS, restore to a different machine or user | Fails by design (ADR 0002). |

### Mitigations

1. **Pick one signing identity before the first real user**, and never change `appId: com.securevault.desktop` or `productName: SecureVault`. Both feed the userData path and, per #43233, the keychain item.
2. **Fix the backup guidance** in `desktop/README.md`: on Windows, back up `Local State` alongside `vault.db` and `vault-key.bin`.
3. **Add a recovery path that does not depend on the OS keystore**, for example a one-time recovery code (the raw 32-byte key shown once) or an encrypted export protected by a passphrase run through Argon2id, which the Go side already uses for passwords. This also covers the "move to a new machine" gap in ADR 0002.
4. **Handle the macOS prompt in the UI**: if unwrap fails on darwin, tell the user to choose "Always Allow" rather than showing a generic error.
5. **Do not ship MSIX or Flatpak** without accounting for the rows above.

## 5. Linux

| Format | Auto-update with electron-updater | Notes |
|---|---|---|
| AppImage | Yes, with an embedded blockmap for delta updates ([v26 AppImage](https://www.electron.build/v26/docs/appimage)) | No desktop integration by default; may need `--no-sandbox` where user namespaces are restricted |
| deb | Yes, `DebUpdater` runs `dpkg -i` through pkexec or sudo; "dpkg performs no signature verification" ([DebUpdater](https://www.electron.build/docs/api/electron-updater.class.debupdater/), v27 docs) | Installs an AppArmor profile |
| rpm | Yes ([v26 auto-update](https://www.electron.build/v26/docs/features/auto-update)) | Not built today |
| Flatpak (Flathub) | No, Flathub updates it | Flathub needs builds "entirely from source," no prebuilt binaries, no network during build ([Flathub requirements](https://docs.flathub.org/docs/for-app-authors/requirements)); the Go sidecar and npm deps would need offline sources. Uses the Electron BaseApp and zypak ([Flatpak Electron guide](https://docs.flatpak.org/en/latest/electron.html)) |
| Snap | No, snapd refreshes "4 times a day" ([Snap updates](https://snapcraft.io/docs/how-to-guides/manage-snaps/manage-updates/)) | Store account needed |

**Ubuntu 24.04 sandbox.** Ubuntu 24.04 restricts unprivileged user namespaces through AppArmor for "all programs on the system that are unprivileged and unconfined," and suggests per-app profiles or `--no-sandbox` (not recommended) ([Ubuntu 24.04 release notes](https://discourse.ubuntu.com/t/ubuntu-24-04-lts-noble-numbat-release-notes/39890)). Electron issue [#42510](https://github.com/electron/electron/issues/42510) reports the "SUID sandbox helper binary... not configured correctly" crash and notes that AppImages mount at random paths, so SUID or path-based fixes do not apply.

- **deb:** electron-builder 26.18.1's `templates/linux/after-install.tpl` sets `chrome-sandbox` to 4755 only when user namespaces fail, and installs a bundled AppArmor profile to `/etc/apparmor.d/` when the system's AppArmor accepts it (inspected in the [app-builder-lib 26.18.1 tarball](https://registry.npmjs.org/app-builder-lib/26.18.1)). An open PR fixes the userns check running as root ([#10658](https://github.com/electron-userland/electron-builder/pull/10658), approved, not merged as of 2026-12-06).
- **AppImage:** the AppRun launcher "only passes `--no-sandbox` to Electron when unprivileged user namespaces are unavailable" ([v26 AppImage](https://www.electron.build/v26/docs/appimage)). That silently disables the renderer sandbox that `desktop/README.md` lists as a control. SecureVault only loads its own loopback origin, which lowers but does not remove the risk. Document it, and recommend the deb on Ubuntu.

**Signing.** AppImages can carry an embedded GPG signature, but displaying it "does not validate the signature" and nothing validates it automatically ([AppImage signatures](https://docs.appimage.org/packaging-guide/optional/signatures.html)). For deb, trust comes from a signed apt repository (`InRelease`/`Release.gpg` checked by apt-secure, [Debian SecureApt](https://wiki.debian.org/SecureApt)), which is only worth running if you host a repo. For direct downloads, publish `SHA256SUMS` signed with a GPG or minisign key.

## 6. Auto-update

**Providers.** GitHub Releases, S3, DigitalOcean Spaces, Cloudflare R2, Keygen and generic HTTPS. Private GitHub repos are "very special" cases and not recommended ([electron-builder auto-update](https://www.electron.build/docs/features/auto-update)).

**Verification per OS in electron-updater 6.8.12 (electron-builder 26):**
- **Windows:** `NsisUpdater` checks the downloaded installer's Authenticode publisher against `publisherName`, but if `publisherName` is null it returns without checking (`out/NsisUpdater.js` lines 85 to 99 in the [6.8.12 tarball](https://registry.npmjs.org/electron-updater/6.8.12)). So unsigned Windows builds update with no authenticity check beyond HTTPS and the sha512 in `latest.yml`, which comes from the same feed.
- **macOS:** "Your application must be signed for automatic updates on macOS" because Squirrel.Mac requires it ([Electron autoUpdater](https://www.electronjs.org/docs/latest/api/auto-updater)); the zip target is "required for Squirrel.Mac" ([v26 auto-update](https://www.electron.build/v26/docs/features/auto-update)).
- **Linux:** no code-signature check; in v27, if no manifest key is configured "verification is skipped with a warning" ([electron-builder auto-update](https://www.electron.build/docs/features/auto-update)).

**Differential updates.** NSIS and the macOS zip publish a blockmap; AppImage embeds it; the updater fetches only changed ranges ([electron-builder auto-update](https://www.electron.build/docs/features/auto-update)).

**update.electronjs.org.** Requires macOS or Windows, a **public** GitHub repo, builds on GitHub Releases, and code signing on macOS ([Electron updates tutorial](https://www.electronjs.org/docs/latest/tutorial/updates)). It is built around Squirrel (Electron's `autoUpdater`), not NSIS, so it does not fit this setup.

**Feasible without signing?** Windows and Linux: technically yes, but an updater that installs unauthenticated code into a password vault is a poor trade. macOS: no. Recommendation: no auto-update until Phase 2 is done. Until then, show a "new version available" link that opens the release page in the browser.

## 7. Building

| Target | Build host | Signing host |
|---|---|---|
| macOS DMG/zip | macOS ("macOS code signing works only on macOS") | macOS with Xcode for notarytool |
| Windows NSIS | Windows, or Linux/macOS with Wine or the `electronuserland/builder:wine` Docker image ([multi-platform build](https://www.electron.build/docs/features/multi-platform-build/)) | Hardware-token OV: Windows. Azure in v26: **unverified** off Windows |
| Linux AppImage/deb | Linux, or any OS via Docker ([multi-platform build](https://www.electron.build/docs/features/multi-platform-build/)) | Any |

The Go sidecar cross-compiles from anywhere because it is pure Go (`CGO_ENABLED=0` in `scripts/build-backend.mjs`). The app has no native Node modules, so the Docker/Wine route is not blocked by that limitation.

**Without CI (owner's current choice).** One Mac can build all three: macOS natively, Linux and Windows through Docker. Signing a Windows build with a USB-token OV certificate then needs a Windows machine or VM. Alternatively use a Linux or Windows machine for Windows and Linux, and a Mac for macOS only.

**GitHub Actions (option only).** Standard runners are free for public repos ([Actions billing](https://docs.github.com/en/actions/concepts/billing-and-usage)). For private repos, per-minute rates are Linux 2-core $0.006, Windows 2-core $0.010, macOS $0.062 ([runner rates](https://docs.github.com/en/billing/reference/actions-minute-multipliers), cached copy dated 2026-11-09). The Free plan includes 2,000 minutes per month ([included usage](https://docs.github.com/en/billing/reference/product-usage-included), cached 2026-10-27), but the billing page says included usage "is expressed as a monetary amount," so how many macOS minutes that buys is **unverified**. Rough estimate (**unverified**): a 15-minute macOS release job costs about $0.93 at list price; one release per month across three OSes stays around $1 to $2.

## 8. Costs

Prices checked 2026-12-06 unless noted.

| Item | Minimum viable | Recommended (owner outside US/Canada) | Recommended (owner in US/Canada) |
|---|---|---|---|
| Apple Developer Program | $0 (unsigned, testing only) | $99/year | $99/year |
| Windows signing | $0 (unsigned) | OV cert on HSM/cloud HSM, about $150 to $500/year (Microsoft's two quoted ranges) | Azure Artifact Signing Basic, $9.99/month ($119.88/year) |
| Microsoft Store (optional) | $0 | $0 individual registration | $0 |
| Linux signing (GPG/minisign) | $0 | $0 | $0 |
| Update hosting | n/a | GitHub Releases, $0 for a public repo; private repo needs a token in the app or another host (S3/R2, **unverified** cost) | same |
| CI | $0 (local builds) | $0 local, or about $1 to $2/month on private-repo Actions (**unverified** estimate) | same |
| Mac hardware | Needed for any macOS build | Needed | Needed |
| **Total per year** | **$0** | **about $250 to $600** | **about $220** |

## Risks

1. **Vault lockout through safeStorage** (section 4). Highest impact. Mitigate with a stable signing identity, fixed `appId`/`productName`, backing up `Local State` on Windows, and a recovery export.
2. **MSIX uninstall deletes the vault** (section 2). Avoid MSIX for direct download.
3. **AppImage silently runs without the Chromium sandbox** on Ubuntu 24.04+ (section 5).
4. **Unsigned auto-update** would install unauthenticated code (section 6).
5. **Sidecar placement on macOS** in `Contents/Resources` may cause notarization trouble (section 3).
6. **Universal macOS build will not work** with one single-arch sidecar (section 3).
7. **Windows signing eligibility** may block the cheap route for an owner in Bangladesh (section 2).
8. **OV certificates now expire within 460 days** and live on hardware, so renewal is a recurring chore (section 2).
9. **electron-builder 27** changes update signing defaults (section 1).
10. **Missing icons**: `directories.buildResources: assets` points at `desktop/assets`, which does not exist, so builds use the default Electron icon.

## Recommended plan

### Phase 1: unsigned builds for personal testing (cost $0)

Goal: installers the owner can install on their own machines, with the key-safety fixes in place first.

- `desktop/README.md`: add `Local State` to the Windows backup list; explain the macOS Keychain prompt and that "Always Allow" is the right answer; explain the macOS 15 "Open Anyway" path in System Settings; recommend the deb over AppImage on Ubuntu 24.04+.
- `desktop/src/main.js`: on darwin, when `KeystoreError` comes from a failed unwrap, show a dialog explaining the Keychain prompt. Resolve the sidecar from `Contents/MacOS` on darwin (see below).
- `desktop/electron-builder.yml`:
  - Move the macOS sidecar to `Contents/MacOS` with `mac.extraFiles: [{ from: build/bin, to: MacOS }]` and drop `build/bin` from the top-level `extraResources` for mac only (keep it for win and linux under their own sections).
  - Add `mac.entitlements: build/entitlements.mac.plist` and `mac.entitlementsInherit: build/entitlements.mac.inherit.plist`.
  - Set `mac.target` arch explicitly to `arm64` and `x64` as separate builds; do not use `universal` yet.
  - Keep `linux.target: [AppImage, deb]` and NSIS `perMachine: false`. Do not add `appx`.
- New `desktop/build/entitlements.mac.plist` and `desktop/build/entitlements.mac.inherit.plist`: only `com.apple.security.cs.allow-jit`.
- `desktop/scripts/build-backend.mjs`: accept an arch argument and write to `build/bin/<os>-<arch>/` (or loop over arm64 and x64 on darwin) so per-arch packaging cannot pick up the wrong binary.
- `desktop/package.json`: add `dist:mac`, `dist:win`, `dist:linux` scripts that build the matching sidecar first.
- Add `desktop/assets/` icons (`icon.icns`, `icon.ico`, `icon.png`).
- Recovery: add a "show recovery key" or passphrase-protected export before anyone stores real data. This touches `desktop/src/keystore.js`, `desktop/src/preload.js` and the UI, and should get its own ADR.

### Phase 2: signing

- macOS: enroll in the Apple Developer Program, create a Developer ID Application certificate, and notarize with an App Store Connect API key (`APPLE_API_KEY`, `APPLE_API_KEY_ID`, `APPLE_API_ISSUER`) or Apple ID credentials as environment variables (exact variable names **unverified**, check the electron-builder notarization page before use). Keep `hardenedRuntime: true`. Verify with `codesign --verify --deep --strict`, `spctl -a -vv`, and check the sidecar's signature separately.
- Windows, eligible country: `win.azureSignOptions` with `publisherName`, `endpoint`, `codeSigningAccountName`, `certificateProfileName`; Azure credentials in the environment, never in the repo.
- Windows, not eligible: buy an OV certificate with a token or cloud HSM; sign on Windows with `win.signtoolOptions` (`certificateSubjectName` or `certificateSha1`) or a custom `sign` hook for a cloud HSM.
- Confirm `resources/bin/securevault-server.exe` is signed after the first build.
- Linux: publish `SHA256SUMS` plus a detached GPG or minisign signature with each release.
- Add `docs/adr/0003-desktop-signing-and-distribution.md` recording the identity, the Team ID, and the rule that `appId` and `productName` never change.

### Phase 3: auto-update

- Add `electron-updater` 6.x as a runtime dependency in `desktop/package.json`.
- `desktop/electron-builder.yml`: add `publish: { provider: github, owner: ..., repo: ... }` (needs a public repo, or a generic HTTPS/S3/R2 host for a private one). Keep the mac `zip` target. Set `win.publisherName` (or rely on `azureSignOptions.publisherName`) so update signatures are checked.
- `desktop/src/main.js`: call `autoUpdater.checkForUpdatesAndNotify()` after the window is ready, only when `app.isPackaged`; let the user choose when to restart. `security.js` blocks all non-local requests from renderers; the updater runs in the main process, so confirm it is not affected.
- Disable updating for AppImage builds that run without the sandbox, or at least warn.
- Before moving to electron-builder 27: generate an Ed25519 update-manifest key, store it outside the repo, and embed the public key.
- CI (optional, owner's call): a tag-triggered workflow with macOS, Windows and Ubuntu jobs, signing secrets in GitHub encrypted secrets.

## Open decisions for the owner

1. **Country and entity for Windows signing.** Individual in Bangladesh means OV certificate or Store; a company in an eligible country unlocks Azure Artifact Signing.
2. **Apple Developer Program** ($99/year), and confirm enrollment is available in the owner's region.
3. **Public or private GitHub repo** for releases. Public enables free Actions runners and simple GitHub Releases updates; private needs another update host.
4. **Recovery design**: recovery code vs passphrase export, and whether it ships before Phase 2.
5. **macOS arch strategy**: separate arm64 and x64 DMGs (recommended) or universal.
6. **Linux formats**: AppImage plus deb (recommended), or drop AppImage because of the sandbox fallback.
7. **Microsoft Store**: worth the MSIX AppData-on-uninstall risk in exchange for free signing and no SmartScreen?
8. **CI or local builds**: stay local, or re-add a release workflow.
