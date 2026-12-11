"use client";

// The install prompt.
//
// A browser offers to install an application only when it decides the
// application qualifies, and it offers once. The prompt is captured here so
// the application can offer it in its own time, rather than being taken by
// surprise or never being offered at all.
//
// The event is captured as soon as the module loads, because a browser
// fires it once and never again.

import * as React from "react";
import { useEffect, useState } from "react";

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let captured: InstallPromptEvent | null = null;
const listeners = new Set<(event: InstallPromptEvent | null) => void>();

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    captured = event as InstallPromptEvent;
    for (const listener of listeners) listener(captured);
  });

  window.addEventListener("appinstalled", () => {
    captured = null;
    for (const listener of listeners) listener(null);
  });
}

export interface InstallState {
  /** True when the browser has offered to install the application. */
  canInstall: boolean;
  /** True when the application is already running as an installed one. */
  installed: boolean;
  /** Asks the browser to install. Resolves to whether it happened. */
  install: () => Promise<boolean>;
}

export function useInstall(): InstallState {
  const [canInstall, setCanInstall] = useState(captured !== null);
  const [installed, setInstalled] = useState(false);

  useEffect(() => {
    const listener = (event: InstallPromptEvent | null) => {
      setCanInstall(event !== null);
      if (!event) setInstalled(true);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const query = window.matchMedia("(display-mode: standalone)");
    const update = () => setInstalled(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  return {
    canInstall,
    installed,
    async install() {
      if (!captured) return false;
      await captured.prompt();
      const choice = await captured.userChoice;
      if (choice.outcome === "accepted") {
        captured = null;
        setCanInstall(false);
        setInstalled(true);
        return true;
      }
      return false;
    },
  };
}
