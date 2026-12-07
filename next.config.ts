import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native / filesystem-heavy server packages stay out of the bundle.
  serverExternalPackages: ["better-sqlite3", "pdfkit", "pdf-parse", "playwright", "imapflow", "mailparser", "nodemailer", "pino"],
  poweredByHeader: false,
  // Resume uploads go through a server action; the default 1 MB is too small for some PDFs.
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
};

export default nextConfig;
