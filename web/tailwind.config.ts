import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        x: {
          black: "#000000",
          surface: "#0A0A0C",
          card: "#111317",
          hover: "#16181C",
          border: "#2F3336",
          text: "#E7E9EA",
          muted: "#71767B",
          blue: "#1D9BF0",
          blueHover: "#1A8CD8",
          green: "#00BA7C",
          amber: "#FFD400",
          red: "#F4212E",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "-apple-system", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
