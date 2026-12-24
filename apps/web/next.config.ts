import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV === "development";
const apiOrigin = process.env.API_ORIGIN ?? "http://localhost:8787";

// The site is built as plain files, which cost no processing time to serve. worker.ts passes /api/* and
// /.well-known/oauth-* to the API Worker when deployed. In "next dev" that file does not run, so Next.js forwards the calls.
const nextConfig: NextConfig = {
  transpilePackages: ["@cop/contracts"],
  ...(isDev
    ? { rewrites: () => Promise.resolve(["/api/:path*", "/.well-known/:file(oauth-[^/]+)/:path*"].map((source) => ({ source, destination: apiOrigin + source.replace(/\(.*\)/, "") }))) }
    : { output: "export" as const }),
};

export default nextConfig;
