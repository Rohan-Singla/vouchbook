import type { MetadataRoute } from "next";

/** Installable on phones: home-screen icon, full screen, and (on iPhone) browser notifications. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Vouchbook",
    short_name: "Vouchbook",
    description: "Back or fade crypto creators' price calls. Solana devnet, play money.",
    start_url: "/",
    display: "standalone",
    background_color: "#0e0d0b",
    theme_color: "#0e0d0b",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
