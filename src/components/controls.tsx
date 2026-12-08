"use client";

import { useActionState, useEffect, useOptimistic, useState, useTransition, type ReactNode } from "react";
import { setRuleEnabled } from "@/lib/actions";
import { applyTheme, normalizeTheme, type ThemeChoice } from "@/lib/theme";

/**
 * Makes the page match the theme saved on the account. The saved choice lives on the server, but the
 * page reads it from localStorage, and the Home Screen app and Safari each have their own localStorage.
 */
export function ThemeSync({ theme }: { theme: string }) {
  useEffect(() => {
    applyTheme(normalizeTheme(theme));
  }, [theme]);
  return null;
}

/** Theme dropdown that previews immediately. The choice is stored when the form is saved. */
export function ThemeSelect({ initial }: { initial: string }) {
  const [value, setValue] = useState<ThemeChoice>(normalizeTheme(initial));
  return (
    <label className="field">Theme
      <select
        name="theme"
        value={value}
        onChange={(event) => {
          const next = normalizeTheme(event.target.value);
          setValue(next);
          applyTheme(next);
        }}
      >
        <option value="system">Match system</option>
        <option value="light">Light</option>
        <option value="dark">Dark</option>
      </select>
    </label>
  );
}

/** A form whose save button says "Saving…" and then "Saved", so a tap never looks like it did nothing. */
export function SaveForm({
  action,
  label,
  className = "panel grid",
  children,
}: {
  action: (formData: FormData) => Promise<void>;
  label: string;
  className?: string;
  children: ReactNode;
}) {
  const [status, submit, pending] = useActionState(async (_previous: "idle" | "saved" | "error", formData: FormData) => {
    try {
      await action(formData);
      return "saved" as const;
    } catch {
      return "error" as const;
    }
  }, "idle" as "idle" | "saved" | "error");
  return (
    <form className={className} action={submit}>
      {children}
      <div className="row">
        <button className="btn" type="submit" disabled={pending}>{pending ? "Saving…" : label}</button>
        <span className="muted" role="status" aria-live="polite">
          {pending ? "" : status === "saved" ? "Saved ✓" : status === "error" ? "Could not save. Try again." : ""}
        </span>
      </div>
    </form>
  );
}

/** On/off switch for one alert rule. Flips instantly and rolls back if the server says no. */
export function RuleSwitch({ id, enabled, label }: { id: string; enabled: boolean; label: string }) {
  const [optimistic, setOptimistic] = useOptimistic(enabled, (_current: boolean, next: boolean) => next);
  const [, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);
  return (
    <span className="switch-wrap">
      <button
        type="button"
        role="switch"
        aria-checked={optimistic}
        aria-label={`${label}: ${optimistic ? "on" : "off"}`}
        className={optimistic ? "switch on" : "switch"}
        onClick={() => {
          const next = !optimistic;
          setFailed(false);
          startTransition(async () => {
            setOptimistic(next);
            try {
              await setRuleEnabled(id, next);
            } catch {
              setFailed(true);
            }
          });
        }}
      >
        <i aria-hidden="true" />
      </button>
      {failed ? <span className="down" role="status">Could not save</span> : null}
    </span>
  );
}
