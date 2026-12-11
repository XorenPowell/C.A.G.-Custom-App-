import type { MetadataRoute } from "next";

// Colors mirror --c-bg in globals.css and the themeColor in layout.tsx.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Call A Guy Chicago",
    short_name: "Call A Guy",
    description: "Call A Guy Chicago — jobs, crews and customers in one place.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#fbf8f0",
    theme_color: "#fbf8f0",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
