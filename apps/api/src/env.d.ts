// Google sign-in is optional, so its secret is not in the required list in wrangler.jsonc.
interface Env {
  GOOGLE_CLIENT_SECRET?: string;
}
