/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 *
 * Founders
 *
 * * Pushpa Devi Jawahar Mallah
 *   * Founder & Chairperson
 *   * Phone: [REDACTED_PUBLIC_PII]
 *   * Email: founder@aitdl.com
 *
 * * Jawahar Ramkripal Mallah
 *   * Founder, Chief Executive Officer (CEO) & Chief Software Architect
 *   * Email: founder@aitdl.com
 *
 * * Websites: aitdl.com | erpnbook.com | smritibooks.com
 *
 * * Version    : 6.32.0
 * * Created    : 2026-07-10
 * * Modified   : 2026-09-17
 * * Copyright  : © AITDL.com and SMRITIBooks.com. All Rights Reserved.
 * * License    : Proprietary Commercial Software
 */

import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const pythonCoreTarget = process.env.PYTHON_CORE_HOST
  ? (process.env.PYTHON_CORE_HOST.startsWith("http")
      ? process.env.PYTHON_CORE_HOST
      : `http://${process.env.PYTHON_CORE_HOST}`)
  : (process.env.BACKEND_API_URL || "http://127.0.0.1:1981");

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    headers: {
      "Cache-Control": "no-store"
    },
    watch: {
      ignored: [
        "**/backend/**",
        "**/scripts/**",
        "**/docs/**",
        "**/*.jsonl",
        "**/*.log",
        "**/*.md",
        "**/.venv/**"
      ]
    },
    proxy: {
      "/api/v1": {
        target: pythonCoreTarget,
        changeOrigin: pythonCoreTarget.startsWith("https://"),
        xfwd: true,
        secure: false
      }
    }
  },
  preview: {
    host: "0.0.0.0",
    port: 3000,
    allowedHosts: true,
    headers: {
      "Cache-Control": "no-store"
    },
    proxy: {
      "/api/v1": {
        target: pythonCoreTarget,
        changeOrigin: pythonCoreTarget.startsWith("https://"),
        xfwd: true,
        secure: false
      }
    }
  },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 700,
    rollupOptions: {
      output: {
        entryFileNames: "assets/[name]-[hash].js",
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash].[ext]",
        manualChunks(id) {
          // ── Vendor: React core (must be first to prevent circular chunk) ─
          if (
            id.includes("/node_modules/react/") ||
            id.includes("/node_modules/react-dom/") ||
            id.includes("/node_modules/scheduler/")
          ) {
            return "vendor-react";
          }
          // ── Vendor: TanStack Query ───────────────────────────────────────
          if (id.includes("@tanstack")) {
            return "vendor-query";
          }
          // ── Vendor: Charts + D3 ─────────────────────────────────────────
          if (id.includes("recharts") || id.includes("/d3-")) {
            return "vendor-charts";
          }
          // ── Vendor: Icons ───────────────────────────────────────────────
          if (id.includes("lucide-react") || id.includes("@material-symbols")) {
            return "vendor-icons";
          }
          // ── Vendor: Animation ───────────────────────────────────────────
          // Match animation packages only; broad substring matching also
          // captures application modules such as sales-promotion services.
          const normalizedId = id.replace(/\\/g, "/");
          if (
            normalizedId.includes("/node_modules/motion/") ||
            normalizedId.includes("/node_modules/framer-motion/")
          ) {
            return "vendor-motion";
          }
          // ── Vendor: Documents & Hardware ────────────────────────────────
          if (id.includes("xlsx") || id.includes("jspdf") || id.includes("html2canvas")) {
            return "vendor-documents";
          }
          if (id.includes("pdf-lib")) {
            return "vendor-pdf";
          }
          if (id.includes("qrcode") || id.includes("qz-tray")) {
            return "vendor-barcode-hw";
          }
          // ── Vendor: Everything else ──────────────────────────────────────
          if (id.includes("node_modules")) {
            return "vendor-core";
          }

          // ── SMRITI: Business Engines ────────────────────────────────────
          if (id.includes("/src/utils/") && id.includes("Engine")) {
            return "smriti-engines";
          }

          // ── SMRITI: Billing Core Workspace (keeps lazy modals in own chunks) ─
          if (
            normalizedId.endsWith("/billing/BillingWorkspace.tsx") ||
            normalizedId.endsWith("/billing/BillingTerm.tsx")
          ) {
            return "smriti-billing";
          }

          // ── SMRITI: Named Studio Tabs ────────────────────────────────────
          if (id.includes("SalesStudioTab")) return "smriti-sales-studio";
          if (id.includes("PurchaseStudioTab")) return "smriti-purchase-studio";
          if (id.includes("ReportDesignerTab")) return "smriti-report-designer";
          if (id.includes("TermsEngineTab")) return "smriti-terms-engine";
          if (id.includes("BarcodeStudioTab")) return "smriti-barcode-studio";
          if (normalizedId.endsWith("/PrintPreviewModal.tsx")) return "smriti-print-preview";
          if (id.includes("DashboardTab")) return "smriti-dashboard";

          // ── SMRITI: Feature Tabs ─────────────────────────────────────────
          if (id.includes("CRMTab") || id.includes("/crm/")) return "smriti-crm";
          if (id.includes("InventoryTab") || id.includes("/inventory/")) return "smriti-inventory";
          if (id.includes("AccountsTab") || id.includes("/accounts/")) return "smriti-accounts";
          if (id.includes("SettingsTab") || id.includes("/settings/")) return "smriti-settings";

          // ── SMRITI: Shared Infrastructure ────────────────────────────────
          if (id.includes("/src/lib/")) return "app-lib";
          if (id.includes("/src/services/")) return "app-services";
          if (id.includes("/src/contexts/")) return "app-contexts";
        }
      }
    }
  }
});
