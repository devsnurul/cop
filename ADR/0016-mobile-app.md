# 0016: One Expo app, and an Android file from our own site

Status: accepted, 2026-12-25

## Context

People want Joint Venture as an app on Android and iPhone. The API was built for this ([ADR-0011](0011-api-keys-mobile-and-ai-access.md)). There is no Google Play or Apple Developer account yet, and the project should cost nothing.

## Decision

- **One codebase** with Expo and TypeScript in `apps/mobile`. It uses the shared contracts, so the app and the API agree on every format. It has its own lock file, because the website and the app need different versions of React.
- **Sign-in in the phone's browser**, on `/app-sign-in`. The person must press a button there: another app on the phone could otherwise ask for a session without being noticed. The address is `space.jointventure.app://signed-in`, protected by PKCE.
- **A recent check stays a server rule.** For an action that needs one, the app asks for `recent`, and the API gives no code until the person has confirmed it is them in the last five minutes.
- **Android from our own site.** GitHub builds the file without a signature. The owner signs it with a key that is only on their computer, and it goes to a private R2 bucket. The web Worker serves that one file at `/download/joint-venture.apk`.
- **iPhone:** GitHub builds the app for the simulator, which proves that it compiles. Installing it on iPhones needs a paid Apple Developer account. Until then, iPhone users add the website to their Home Screen.

## Consequences

- If the signing key is lost, nobody can update an installed app. They would have to remove it and install a new one.
- Android warns about apps that don't come from Google Play, and the app doesn't update itself.
- No push notifications yet. They need a Firebase project, and an Apple account for iPhones.
- An `https` address claimed by the app would be safer than a custom scheme. It can replace it once the app is in the stores.
