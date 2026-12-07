import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native / filesystem-heavy server packages stay out of the bundle.
  serverExternalPackages: ["better-sqlite3", "pdfkit", "pdf-parse", "playwright", "imapflow", "mailparser", "nodemailer", "pino"],
  poweredByHeader: false,
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
