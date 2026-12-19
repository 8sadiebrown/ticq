"use client";

import { useState, useSyncExternalStore } from "react";
import { isNativeApp, shareLink } from "@/lib/native";

const subscribe = () => () => undefined;

/** Share button shown only inside the native iOS app, so the website looks exactly as before. */
export function ShareButton({ title, text, path, label = "Share" }: { title: string; text?: string; path: string; label?: string }) {
  const native = useSyncExternalStore(subscribe, isNativeApp, () => false);
  const [note, setNote] = useState("");
  if (!native) return null;
  return (
    <button
      className="btn-ghost"
      type="button"
      onClick={async () => {
        const url = new URL(path, window.location.origin).href;
        const result = await shareLink({ title, text, url });
        if (result === "copied") setNote("Link copied");
      }}
    >
      {note || label}
    </button>
  );
}
