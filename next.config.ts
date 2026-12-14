import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The app is fully authenticated and dynamic: stay on the classic rendering
  // model (no Cache Components).
  cacheComponents: false,
  // Heavy libraries loaded as-is by Node (not bundled): pdfmake/pdfkit read
  // font data from disk, unpdf ships pdf.js.
  serverExternalPackages: ["pdfmake", "pdfkit", "unpdf", "exceljs", "tesseract.js", "@napi-rs/canvas"],
  // OCR: Tesseract's French model and WebAssembly files are loaded at runtime,
  // so they must be explicitly traced into the import analysis function (Vercel).
  outputFileTracingIncludes: {
    "/api/trips/*/import/analyze": [
      "./node_modules/@tesseract.js-data/fra/4.0.0_best_int/**",
      "./node_modules/tesseract.js/src/**",
      "./node_modules/tesseract.js-core/**",
    ],
  },
  experimental: {
    serverActions: { bodySizeLimit: "25mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
