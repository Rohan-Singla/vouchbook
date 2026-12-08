import type { NextConfig } from "next";

// The backend is services/api. The browser calls it through these same-origin paths, so Privy's
// cookie reaches it and no API key or RPC URL ever ships in the page.
const API_URL = process.env.API_URL ?? "http://localhost:4000";

// A production build without these would ship localhost addresses: the browser would try to reach
// the visitor's own machine (Chrome asks for permission) and the live site would have no backend.
if (process.env.NODE_ENV === "production") {
  const missing = ["API_URL", "NEXT_PUBLIC_API_WS_URL"].filter((k) => !process.env[k]);
  if (missing.length) throw new Error(`set ${missing.join(", ")} before building for production`);
}

const nextConfig: NextConfig = {
  // Market pages moved from /take/<id> to /m/<id>-<words>; links already on X, in notifications and in
  // blinks keep working. Query strings (a tail link's side and amount) pass through.
  async redirects() {
    return [
      { source: "/take/:id", destination: "/m/:id", permanent: true },
      { source: "/take/:id/opengraph-image", destination: "/m/:id/opengraph-image", permanent: true },
    ];
  },
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${API_URL}/api/:path*` },
      { source: "/rpc", destination: `${API_URL}/rpc` },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  transpilePackages: ["@backtake/shared"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
    // @anchor-lang/core's browser build still has a `require("fs")` on its Node-only
    // `Wallet.local()` path. It never runs in the browser, but the bundler must resolve it.
    resolveAlias: {
      fs: { browser: "./src/lib/empty-module.ts" },
    },
  },
};

export default nextConfig;
