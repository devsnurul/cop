// Runs after "next build".
//
// 1. Takes Next.js's own scripts out of the pages that only show text, so a first visit loads no script files.
// 2. Puts a content security policy in every page, with the hash of each script written in it.
//    A script that is not in the built file, or not from this site, does not run.
// 3. Corrects file names. On Windows, Next.js writes "__next.a/b.txt" where the browser asks for "__next.a.b.txt".
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { GUIDES } from "../lib/guides.ts";

export function addPolicy(html) {
  const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const hashes = [...new Set(inline)].map((code) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`);
  const policy = [
    "default-src 'self'", `script-src 'self' ${hashes.join(" ")}`.trim(), "style-src 'self'", "img-src 'self' data:",
    "object-src 'none'", "base-uri 'none'", "form-action 'self'",
  ].join("; ");
  const result = html.replace(/<head[^>]*>/, (head) => `${head}<meta http-equiv="Content-Security-Policy" content="${policy}"/>`);
  if (result === html) throw new Error("This page has no <head>, so it would have no policy.");
  return result;
}

/** Pages without anything that needs React. Their links are normal links, and <details> and the theme button work without it. */
const PLAIN = ["index.html", "404.html", "_not-found.html", "offline.html", "install.html", ...GUIDES.map((g) => `${g.path.slice(1)}.html`)];
/** One layout serves every page and says English, so a page under /bn gets its language here. */
export const withLanguage = (html, name) => (name.startsWith("bn/") ? html.replace('<html lang="en"', '<html lang="bn"') : html);
/** Leaves only the two short scripts of app/layout.tsx and the data for search engines. */
export const withoutNext = (html) => {
  const page = html.replace(/<link rel="preload" as="script"[^>]*>/g, "");
  const head = page.indexOf("</head>");
  return page.replace(/<script([^>]*)>[\s\S]*?<\/script>/g, (tag, attributes, at) => ((attributes === "" && at < head) || attributes.includes("ld+json") ? tag : ""));
};

/** Folders inside one that starts with "__next." belong to the file name. */
export const flatName = (path) => {
  const [folder, name] = path.replaceAll("\\", "/").split(/(?<=^|\/)(?=__next\.)/);
  return name === undefined ? folder : folder + name.replaceAll("/", ".");
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const built = readdirSync("out", { recursive: true });
  for (const name of built.filter((n) => n.endsWith(".txt"))) renameSync(join("out", name), join("out", flatName(name)));
  const files = built.filter((name) => name.endsWith(".html"));
  for (const file of files) {
    const name = file.replaceAll("\\", "/");
    const html = withLanguage(readFileSync(join("out", name), "utf8"), name);
    writeFileSync(join("out", name), addPolicy(PLAIN.includes(name) ? withoutNext(html) : html));
  }
  console.log(`Added the policy to ${files.length} pages`);
}
