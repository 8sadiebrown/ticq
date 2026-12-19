import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import "./globals.css";
import { NativeBridge } from "@/components/native-bridge";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });

export const metadata: Metadata = {
  title: { default: "Ticq", template: "%s · Ticq" },
  description: "Every move, explained. Your 7am Brief, with plain English and the detail one tap away.",
  applicationName: "Ticq",
  manifest: "/manifest.webmanifest",
  appleWebApp: { capable: true, title: "Ticq", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f5f7" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0e12" },
  ],
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("ticq-theme");var d=t==="dark"||((!t||t==="system")&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);if("serviceWorker" in navigator){navigator.serviceWorker.register("/sw.js");}}catch(e){}`,
          }}
        />
      </head>
      <body>{children}<NativeBridge /></body>
    </html>
  );
}
