import type { NextConfig } from "next";

// When deployed, worker.ts passes /api/* to the API Worker. In "next dev" that file does not run,
// so Next.js forwards the calls.
const isDev = process.env.NODE_ENV === "development";
const apiOrigin = process.env.API_ORIGIN ?? "http://localhost:8787";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  transpilePackages: ["@cop/contracts"],
  headers: () =>
    Promise.resolve([
      {
        source: "/:path*",
        // worker.ts replaces the content security policy with a stricter one for each response.
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "Strict-Transport-Security", value: "max-age=31536000" },
        ],
      },
    ]),
  rewrites: () =>
    Promise.resolve(isDev ? [{ source: "/api/:path*", destination: `${apiOrigin}/api/:path*` }] : []),
};

export default nextConfig;
