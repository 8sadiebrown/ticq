export type ThemeChoice = "system" | "light" | "dark";

export function normalizeTheme(value: string | null | undefined): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system";
}

/** Apply a theme to the page and remember it on this device. Safe to call anywhere in the browser. */
export function applyTheme(choice: ThemeChoice): void {
  try {
    localStorage.setItem("ticq-theme", choice);
  } catch {
    /* private mode */
  }
  const dark = choice === "dark" || (choice === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}
