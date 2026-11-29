// Light/dark theme toggle — stores the current theme in React state and
// applies Tailwind's `dark` class on <html> so all `dark:` styles activate.
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type Theme = "light" | "dark"; // the only two themes the app supports

interface ThemeContextValue {
  theme: Theme; // currently active theme
  toggleTheme: () => void; // flips light <-> dark
}

const ThemeContext = createContext<ThemeContextValue | undefined>(undefined); // context holding the theme + toggle

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Initialise from the OS preference (dark if the system prefers it).
  const [theme, setTheme] = useState<Theme>(() =>
    typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light"
  );

  // Whenever the theme changes, toggle the `dark` class on the root element.
  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
  }, [theme]);

  const toggleTheme = () => setTheme((t) => (t === "dark" ? "light" : "dark")); // switch to the other theme

  // Expose { theme, toggleTheme } to the whole component tree.
  return <ThemeContext.Provider value={{ theme, toggleTheme }}>{children}</ThemeContext.Provider>;
}

// Hook for consuming the theme — must be used inside <ThemeProvider>.
export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
