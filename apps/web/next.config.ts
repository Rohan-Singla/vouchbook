import type { NextConfig } from "next";

// The backend is services/api. The browser calls it through these same-origin paths, so Privy's
// cookie reaches it and no API key or RPC URL ever ships in the page.
const API_URL = process.env.API_URL ?? "http://localhost:4000";

const nextConfig: NextConfig = {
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
