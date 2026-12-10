import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The application runs entirely in the browser, so the shipped artefact is a
  // static export. Self-hosting serves it from nginx; there is no Node
  // runtime in production.
  output: "export",
  trailingSlash: true,
  // A static export has no image optimiser, so next/image must serve the
  // file as it is.
  images: {
    unoptimized: true,
  },
  // Next.js 16 uses Turbopack by default. The WebAssembly engine and its
  // worker are served from the same origin and must never be fetched from a
  // third-party host.
  turbopack: {},
};

export default nextConfig;
