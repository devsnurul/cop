/**
 * Runs first in every page. The other two production addresses lead to the same page on the main one, and plain http moves to https.
 * The host should do the second itself; this is for when it does not. The names are written out, so staging and this computer never match.
 * A script, so the pages stay plain files. The build puts its hash in the policy. Like the theme script, it uses no quotes, "<", ">" or "&".
 */
export const TO_HTTPS = String.raw`/^(www\.jointventure\.space|cop-web-production\.devs-nirimon\.workers\.dev)$/.test(location.hostname) ? location.replace(${"`https://jointventure.space`"} + location.pathname + location.search + location.hash) : location.protocol !== ${"`http:`"} || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.replace(${"`https:`"} + location.href.slice(5))`;
