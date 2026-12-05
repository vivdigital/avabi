/**
 * Shared LIVE-PREVIEW OAuth client (server-only — NEVER import from the client).
 *
 * The sandbox serves each live preview on a dynamic `https://*.grok-sandbox.com`
 * URL, which can't be pre-registered per app. The broker instead exposes ONE
 * shared "preview" client that accepts any
 * `https://*.grok-sandbox.com/api/auth/oauth2/callback/*`.
 *
 * The preview client secret is read only from GROK_AUTH_CLIENT_SECRET. Do not
 * hardcode it. When that variable is unset or empty, live-preview sign-in is
 * disabled (see getPreviewClientSecret and PREVIEW_SIGN_IN_DISABLED_MESSAGE).
 * When deployed, the deployer injects a per-app GROK_AUTH_* that server.ts uses.
 */
export const PREVIEW_CLIENT_ID = "grok_preview";

/** The shared auth broker issuer (OIDC discovery lives under it). */
export const GROK_ISSUER_DEFAULT = "https://auth.grok.me";

/**
 * Host patterns whose callbacks the preview client accepts. Better Auth derives
 * the live preview's real origin from the request host and validates it against
 * this list (wildcard-matched), so the OAuth `redirect_uri` becomes the concrete
 * `https://<preview-host>/api/auth/oauth2/callback/...` the broker allows.
 */
export const PREVIEW_ALLOWED_HOSTS = ["*.grok-sandbox.com"] as const;

/** Shown when live-preview sign-in is attempted without GROK_AUTH_CLIENT_SECRET. */
export const PREVIEW_SIGN_IN_DISABLED_MESSAGE =
  "Live-preview sign-in is disabled because GROK_AUTH_CLIENT_SECRET is not set.";

/**
 * Preview / federated OAuth client secret. Read only from the environment.
 * Empty or whitespace values are treated as unset.
 */
export function getPreviewClientSecret(): string | undefined {
  const value = process.env.GROK_AUTH_CLIENT_SECRET?.trim();
  return value ? value : undefined;
}
