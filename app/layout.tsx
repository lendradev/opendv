import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

import { ServiceWorkerRegistration } from "@/components/pwa/service-worker-registration";
import { META_POLICY } from "@/lib/security/policy";

export const metadata: Metadata = {
  title: "Open Data Visualizer",
  description:
    "Open-source application for exploring and visualising your own data.",
  manifest: "/manifest.webmanifest",
  applicationName: "Open Data Visualizer",
  appleWebApp: {
    capable: true,
    title: "OpenDV",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [{ url: "/icons/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/icons/icon-192.png", sizes: "192x192" }],
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#171717" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/*
         * The policy travels with the page.
         *
         * The application is a static export, and a self-hoster may serve
         * it from a server that knows nothing about headers. A policy that
         * only exists in the serving configuration is a policy that most
         * deployments do not have, so the page carries one of its own. A
         * server that sends the policy as a header sends the whole of it.
         */}
        <meta httpEquiv="Content-Security-Policy" content={META_POLICY} />
      </head>
      <body>
        {children}
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}
