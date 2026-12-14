import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // L'application est entièrement authentifiée et dynamique : on reste sur le
  // modèle de rendu classique (pas de Cache Components).
  cacheComponents: false,
  // Bibliothèques lourdes chargées telles quelles par Node (pas de bundling) :
  // pdfmake/pdfkit lisent leurs polices AFM sur le disque, unpdf embarque pdf.js.
  serverExternalPackages: ["pdfmake", "pdfkit", "unpdf", "exceljs", "tesseract.js", "@napi-rs/canvas"],
  // OCR : le modèle français et les fichiers WebAssembly de Tesseract sont chargés à l'exécution,
  // ils doivent être embarqués explicitement dans la fonction d'analyse des imports (Vercel).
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
