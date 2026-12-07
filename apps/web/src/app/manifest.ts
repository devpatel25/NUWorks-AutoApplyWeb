import type { MetadataRoute } from "next";

export const THEME_COLOR = "#c8102e";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "NUworks Auto-Apply",
    short_name: "Auto-Apply",
    description: "Approval-gated auto-submit for NUworks co-op postings.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    theme_color: THEME_COLOR,
    background_color: "#ffffff",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
