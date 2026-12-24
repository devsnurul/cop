# Joint Venture for Android and iPhone

One Expo app (React Native, TypeScript). It talks to the same API as the website and uses the same contracts from `packages/contracts/src`. It is not an npm workspace of the main project, so it has its own `package-lock.json`.

## Run it

You need Node 22.19 or newer. From this folder:

```sh
npm ci --workspaces=false
npm run typecheck
npm test
npx expo run:android      # needs Android Studio and a phone or emulator
npx expo run:ios          # needs a Mac with Xcode
```

The app uses `https://jointventure.space`. For another server, set the address when you build:

```sh
EXPO_PUBLIC_API_ORIGIN=https://staging.example npx expo run:android
```

The address must be `https`: a release build refuses anything else. That server must allow `space.jointventure.app://signed-in` in `MOBILE_REDIRECT_URIS`. Expo Go cannot sign in, because it does not own that address.

## How it works

- **Signing in:** the phone's browser opens `/app-sign-in`. The app gets a one-time code back, checks its `state`, and exchanges it with PKCE. The token is only in the Keychain or Keystore.
- **A second check:** for decisions about money the API can ask that it is really you. The app asks for a 2FA code, or opens the browser again, and then sends the same request.
- **Sending twice:** a command whose answer was lost is sent again with the same `Idempotency-Key`, so it is saved once.
- **What people see** follows the features and permissions the API returns. The API still checks every action.
- **`src/lib/intl.ts`:** Hermes cannot format a BigInt. Without this file every amount would crash the app.
- **Sheets:** iOS shows a sheet over another one only when it is inside it. `src/ui/over-sheet.tsx` takes care of that.

`npx expo export -p web` makes a web build. It exists only for tests and screenshots, with stand-ins for the browser and the secure store from `test/web-mocks`. Never publish it: it would keep the token in the browser's storage.

## Build

`android/` and `ios/` are made by `npx expo prebuild --no-install -p android` (or `ios`) and are not in Git. Change `app.json` instead. `.github/workflows/mobile.yml` builds both.

For each release, raise `version` in `app.json`, and also `android.versionCode` and `ios.buildNumber`. A store never accepts the same number twice.

### Sign the Android app

The workflow makes files without a signature, and a phone does not install those. Make a key once:

```sh
keytool -genkeypair -v -keystore joint-venture.keystore -alias joint-venture -keyalg RSA -keysize 4096 -validity 10950
```

Keep the key and its password in two safe places, never in Git. If you lose the key, people who installed the file from the website can never update it.

Get the files from the release of the tag. **Before you sign, compare them** with the SHA-256 values that the `android` job shows on the run's page on GitHub:

```sh
sha256sum joint-venture-unsigned.apk
```

```sh
zipalign -P 16 -f 4 joint-venture-unsigned.apk aligned.apk
apksigner sign --ks joint-venture.keystore --ks-key-alias joint-venture --out joint-venture.apk aligned.apk
apksigner verify --print-certs joint-venture.apk
jarsigner -keystore joint-venture.keystore -signedjar joint-venture.aab joint-venture-unsigned.aab joint-venture
```

The `.apk` is for the website, the `.aab` for Google Play.

## What each store needs

Both need a public privacy page, a support page, a way to ask for deletion of an account, and a test account for the reviewer with sample data and no 2FA. The text is in [store/listing.md](store/listing.md).

**Google Play:** a developer account (one payment), the `.aab`, a 512×512 icon, a 1024×500 picture, screenshots no more than twice as tall as wide, the content rating, and the Data safety and financial features forms. New personal accounts must first run a closed test; read the current rules in the Play Console.

**App Store:** an Apple Developer account (paid each year), a Mac with Xcode to sign and upload, screenshots in Apple's sizes, and the App Privacy answers. Apple may ask for Sign in with Apple, or an equal choice, because people sign in with Google. Read guideline 4.8 before you send it.

## Not in this version

Push notifications (they need a Firebase account), records without internet, uploads, and recording fees of a club. The app opens the website for those it can.
