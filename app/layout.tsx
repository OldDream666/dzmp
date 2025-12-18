import type { Metadata } from "next";
import localFont from "next/font/local";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";

const miSans = localFont({
  src: [
    {
      path: "../public/fonts/MiSansVF.woff2",
      weight: "100 900",
      style: "normal",
    },
    {
      path: "../public/fonts/MiSans-Regular.woff2",
      weight: "400",
      style: "normal",
    },
  ],
  variable: "--font-mi-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "2026成都工业学院宜宾校区曲秋书院元旦跨年晚会",
  description: "",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN">
      <body
        className={`${miSans.className} ${miSans.variable} antialiased`}
      >
        {children}
        <SpeedInsights />
      </body>
    </html>
  );
}
