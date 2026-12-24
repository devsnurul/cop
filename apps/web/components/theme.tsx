"use client";

import { Moon, Sun } from "lucide-react";
import { Button } from "@/components/ui/button";

export const THEMES = [["system", "Same as device"], ["light", "Light"], ["dark", "Dark"]] as const;
export type Theme = (typeof THEMES)[number][0];

export function currentTheme(): Theme {
  try {
    return (localStorage.getItem("theme") as Theme | null) ?? "system";
  } catch {
    return "system";
  }
}

/** The script in app/layout.tsx applies the choice. */
export function setTheme(theme: Theme) {
  try {
    if (theme === "system") localStorage.removeItem("theme");
    else localStorage.setItem("theme", theme);
  } catch {
    // The browser blocks storage, so the site follows the device.
  }
  window.dispatchEvent(new Event("storage"));
}

export function ThemeButton() {
  return (
    <Button variant="ghost" size="icon" aria-label="Switch between light and dark" onClick={() => setTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark")}>
      <Moon aria-hidden className="dark:hidden" />
      <Sun aria-hidden className="hidden dark:block" />
    </Button>
  );
}
