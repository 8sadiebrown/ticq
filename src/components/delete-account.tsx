"use client";

import { useState } from "react";
import { deleteAccount } from "@/lib/actions";

/** Settings > Delete account: the red button only works after the reader types DELETE. */
export function DeleteAccountForm() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const ready = typed.trim() === "DELETE";
  if (!open) {
    return (
      <button className="btn-ghost btn-danger" type="button" onClick={() => setOpen(true)}>
        Delete account…
      </button>
    );
  }
  return (
    <form action={deleteAccount} className="grid" style={{ gap: 10 }}>
      <label className="field">
        Type DELETE to confirm
        <input
          name="confirm"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
        />
      </label>
      <div className="row">
        <button className="btn btn-danger" type="submit" disabled={!ready} aria-disabled={!ready}>
          Permanently delete my account
        </button>
        <button className="btn-ghost" type="button" onClick={() => { setOpen(false); setTyped(""); }}>
          Cancel
        </button>
      </div>
    </form>
  );
}
