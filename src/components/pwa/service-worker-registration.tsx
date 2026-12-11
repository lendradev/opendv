"use client";

// Registers the service worker.
//
// The worker is what makes the application usable offline. It is registered
// after the page has loaded, so it never competes with the first render for
// the network, and only on a secure origin: a service worker over plain
// HTTP would never be allowed to run anyway.

import { useEffect } from "react";

export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator)) return;
    if (window.location.protocol !== "https:" && window.location.hostname !== "localhost" && window.location.hostname !== "127.0.0.1") {
      return;
    }

    const register = () => {
      void navigator.serviceWorker.register("/sw.js", { scope: "/" });
    };

    if (document.readyState === "complete") {
      register();
      return;
    }
    window.addEventListener("load", register, { once: true });
  }, []);

  return null;
}
