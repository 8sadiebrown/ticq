"use client";

import { useEffect } from "react";
import { hapticSelection, hapticSuccess, hapticTap, isNativeApp, openExternal, registerNativePush } from "@/lib/native";

function isOutsideLink(anchor: HTMLAnchorElement): boolean {
  const href = anchor.getAttribute("href") || "";
  if (!/^(https?:)?\/\//i.test(href)) return false;
  try {
    return new URL(anchor.href, window.location.href).origin !== window.location.origin;
  } catch {
    return false;
  }
}

/**
 * Mounted once in the root layout. In regular browsers it does nothing at all.
 * Inside the Capacitor iOS app it opens outside links in the Safari sheet, adds light haptics,
 * and registers for push notifications (saved once the reader is signed in).
 */
export function NativeBridge() {
  useEffect(() => {
    if (!isNativeApp()) return;
    document.documentElement.classList.add("native-app");

    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      const target = event.target as Element | null;
      const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (anchor && isOutsideLink(anchor)) {
        event.preventDefault();
        void openExternal(anchor.href);
        return;
      }
      if (anchor && anchor.closest(".mobile-nav, .side .nav, .sub")) hapticSelection();
    };
    // Links that script opens with window.open(..., "_blank").
    const originalOpen = window.open;
    window.open = function (url?: string | URL, target?: string, features?: string) {
      const href = url ? new URL(String(url), window.location.href).href : "";
      if (href && new URL(href).origin !== window.location.origin && /^https?:/.test(href)) {
        void openExternal(href);
        return null;
      }
      return originalOpen.call(window, url, target, features);
    } as typeof window.open;

    const onSubmit = (event: SubmitEvent) => {
      const form = event.target as HTMLFormElement | null;
      if (form?.querySelector("[data-haptic-success]") || form?.hasAttribute("data-haptic-success")) hapticSuccess();
      else hapticTap();
    };

    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    void registerNativePush();
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      window.open = originalOpen;
    };
  }, []);
  return null;
}
