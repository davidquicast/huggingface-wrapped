import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";

/**
 * Framed only by the Hugging Face Space page (and itself; local harnesses in
 * development). The page talks to this server only: injected code could not send
 * the stored session anywhere else. Next.js needs inline scripts and styles.
 */
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://huggingface.co https://*.huggingface.co",
  "font-src 'self' data:",
  "media-src 'self' data: blob:",
  `connect-src 'self' data: blob:${dev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "frame-src 'none'",
  "form-action 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  `frame-ancestors 'self' https://huggingface.co${dev ? " http://localhost:* http://127.0.0.1:*" : ""}`,
].join("; ");

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  serverExternalPackages: ["@resvg/resvg-js", "sharp"],
  // The app never uses next/image: without this, /_next/image would be an open
  // image proxy that spends our CPU and Hub quota.
  images: { unoptimized: true },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]),
          { key: "Content-Security-Policy", value: CSP },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
