/**
 * Runs first in every page and moves plain http visits to https. The host should do this itself; this is for when it does not.
 * A script, so the pages stay plain files. The build puts its hash in the policy. Like the theme script, it uses no quotes, "<", ">" or "&".
 */
export const TO_HTTPS = String.raw`location.protocol !== ${"`http:`"} || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.replace(${"`https:`"} + location.href.slice(5))`;
