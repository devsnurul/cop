import config from "../app.json";

/** Set EXPO_PUBLIC_API_ORIGIN when building for another site, such as staging. */
export const ORIGIN = (process.env.EXPO_PUBLIC_API_ORIGIN || "https://jointventure.space").replace(/\/+$/, "");
export const APP_VERSION = config.expo.version;
