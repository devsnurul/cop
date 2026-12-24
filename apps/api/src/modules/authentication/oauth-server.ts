import { AsyncLocalStorage } from "node:async_hooks";
import { env } from "cloudflare:workers";
import { oauthProvider } from "@better-auth/oauth-provider";
import { sha256 } from "../../platform/crypto";
import { APP_TOKEN_PREFIX, MCP_PATH } from "./credentials";

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;
/** Lets an app stay connected without asking the person again every hour. Every app asks for it: see api-access/connect.ts. */
export const STAY_CONNECTED = "offline_access";

/** The organization the person chose on our consent page, for as long as that one request runs. */
export const chosenOrganization = new AsyncLocalStorage<string>();

const provider = oauthProvider({
  // Tokens are random text that we look up, not signed documents, so revoking works at once and there are no signing keys.
  disableJwtPlugin: true,
  storeTokens: { hash: (token) => sha256(token) },
  prefix: { opaqueAccessToken: APP_TOKEN_PREFIX, refreshToken: "jvr_" },
  scopes: ["read", "draft", STAY_CONNECTED],
  grantTypes: ["authorization_code", "refresh_token"],
  accessTokenExpiresIn: 60 * MINUTE,
  refreshTokenExpiresIn: 30 * DAY,
  // An app that lost the answer may ask once more. After that, a reused refresh token ends the whole connection.
  refreshTokenReuseInterval: 30,
  // Apps register themselves, as the MCP specification expects. It gives them nothing until a person connects them.
  allowDynamicClientRegistration: true,
  allowUnauthenticatedClientRegistration: true,
  clientRegistrationDefaultApplicationType: "infer",
  advertisedMetadata: { token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"] },
  resources: [{ identifier: `${env.APP_URL}${MCP_PATH}`, name: "Joint Venture MCP" }],
  clientRegistrationDefaultResources: [`${env.APP_URL}${MCP_PATH}`],
  resourceSeedScope: "process",
  loginPage: `${env.APP_URL}/connect`,
  consentPage: `${env.APP_URL}/connect`,
  postLogin: { page: `${env.APP_URL}/connect`, shouldRedirect: () => false, consentReferenceId: () => chosenOrganization.getStore() },
});

const { oauth2Authorize, oauth2Consent, oauth2Token, oauth2Revoke, registerOAuthClient } = provider.endpoints;
/**
 * Lets AI apps such as Claude and ChatGPT connect with OAuth 2.1. Only the routes that need it load it.
 * Built once, when the Worker starts, and without the library's other 29 addresses: building it for each request
 * would take more than the 10 ms of processing that Cloudflare's free plan allows.
 */
export const oauthServer = { ...provider, endpoints: { oauth2Authorize, oauth2Consent, oauth2Token, oauth2Revoke, registerOAuthClient } };
