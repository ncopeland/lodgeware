/**
 * Named site themes. Layout writes these onto CSS variables.
 * Parchment is the default. Celestial is the blue theme.
 * Lodge branding colors apply only on parchment, so a named blue theme stays blue.
 */

export type ThemeId = "parchment" | "celestial";

export type ThemeTokens = {
  id: ThemeId;
  label: string;
  primary: string;
  accent: string;
  bg: string;
  ink: string;
  paper: string;
  muted: string;
  line: string;
  onPrimary: string;
};

export const PARCHMENT_THEME: ThemeTokens = {
  id: "parchment",
  label: "Parchment",
  primary: "#1a2744",
  accent: "#b8973a",
  bg: "#f4f1e8",
  ink: "#1c1917",
  paper: "#fffcf5",
  muted: "#5c564c",
  line: "rgba(26, 39, 68, 0.12)",
  onPrimary: "#fffcf5",
};

export const CELESTIAL_THEME: ThemeTokens = {
  id: "celestial",
  label: "Celestial",
  primary: "#1c2a4d",
  accent: "#d4af37",
  bg: "#f7f8fc",
  ink: "#141924",
  paper: "#ffffff",
  muted: "#3d465c",
  line: "rgba(28, 42, 77, 0.16)",
  onPrimary: "#f7f8fc",
};

const HEX = /^#[0-9a-fA-F]{6}$/;

function hexOr(value: string | null | undefined, fallback: string): string {
  const v = (value ?? "").trim();
  return HEX.test(v) ? v : fallback;
}

export function resolveTheme(input?: {
  theme?: string | null;
  branding?: { primary?: string; accent?: string; bg?: string; ink?: string } | null;
  lodge?: { primaryColor?: string; accentColor?: string; bgColor?: string; inkColor?: string } | null;
} | null): ThemeTokens {
  if (input?.theme === "celestial") return { ...CELESTIAL_THEME };
  const brand = input?.branding;
  const lodge = input?.lodge;
  return {
    ...PARCHMENT_THEME,
    primary: hexOr(lodge?.primaryColor || brand?.primary, PARCHMENT_THEME.primary),
    accent: hexOr(lodge?.accentColor || brand?.accent, PARCHMENT_THEME.accent),
    bg: hexOr(lodge?.bgColor || brand?.bg, PARCHMENT_THEME.bg),
    ink: hexOr(lodge?.inkColor || brand?.ink, PARCHMENT_THEME.ink),
  };
}

export function themeStyle(theme: ThemeTokens): Record<string, string> {
  return {
    "--primary": theme.primary,
    "--accent": theme.accent,
    "--bg": theme.bg,
    "--ink": theme.ink,
    "--paper": theme.paper,
    "--muted": theme.muted,
    "--line": theme.line,
    "--on-primary": theme.onPrimary,
  };
}
