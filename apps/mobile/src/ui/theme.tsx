import * as SecureStore from "expo-secure-store";
import * as SystemUI from "expo-system-ui";
import { createContext, use, useEffect, useMemo, useState, type ReactNode } from "react";
import { useColorScheme } from "react-native";

/** The website's colors, from apps/web/app/globals.css, as hex. */
const light = {
  background: "#f7faf8", foreground: "#121d19", card: "#ffffff", bar: "#ffffff", primary: "#0f5841", onPrimary: "#f9fdfb", secondary: "#def3e9", onSecondary: "#084231",
  muted: "#57645f", accent: "#e9f0ec", success: "#17653c", successSoft: "#e2efe7", warning: "#845011", warningSoft: "#f6ecdd", destructive: "#ba1e20", destructiveSoft: "#f8e4e3",
  border: "#dde3e0", input: "#89928d", stageTop: "#c1ebd8", stage: "#f7faf8", stageMuted: "#40524b", stageLine: "#a9cdbd", scrim: "rgba(7,17,13,0.5)",
};
const dark: typeof light = {
  background: "#0b110f", foreground: "#ebf0ed", card: "#121917", bar: "#0e1513", primary: "#7cd2ae", onPrimary: "#011c12", secondary: "#17382b", onSecondary: "#cdeede",
  muted: "#9ca8a3", accent: "#1f2824", success: "#7ad59c", successSoft: "#1b2f26", warning: "#eabc6e", warningSoft: "#302b1c", destructive: "#f87e77", destructiveSoft: "#35211f",
  border: "#28302d", input: "#67726d", stageTop: "#113b2f", stage: "#0b110f", stageMuted: "#a8b9b2", stageLine: "#2f5446", scrim: "rgba(0,0,0,0.65)",
};
export type Colors = typeof light;

export type ThemeChoice = "system" | "light" | "dark";
const KEY = "theme";
const ThemeContext = createContext<{ colors: Colors; dark: boolean; choice: ThemeChoice; choose: (choice: ThemeChoice) => void } | null>(null);

export function useTheme() {
  const theme = use(ThemeContext);
  if (!theme) throw new Error("Use this inside ThemeProvider");
  return theme;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [choice, setChoice] = useState<ThemeChoice | null>(null);
  useEffect(() => {
    void SecureStore.getItemAsync(KEY).catch(() => null).then((saved) => setChoice(saved === "light" || saved === "dark" ? saved : "system"));
  }, []);
  const isDark = choice === "dark" || (choice !== "light" && system === "dark");
  const colors = isDark ? dark : light;
  useEffect(() => {
    // Behind the keyboard and while the phone turns.
    void SystemUI.setBackgroundColorAsync(colors.background);
  }, [colors]);
  const value = useMemo(
    () => ({
      colors, dark: isDark, choice: choice ?? "system",
      choose: (next: ThemeChoice) => {
        setChoice(next);
        void SecureStore.setItemAsync(KEY, next);
      },
    }),
    [colors, isDark, choice],
  );
  // The splash screen is still there. Without this the wrong colors would flash.
  return choice === null ? null : <ThemeContext value={value}>{children}</ThemeContext>;
}
