import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";

// 字体已按页面实际用字子集化，并把可变字重轴收窄到 400-700（实测量只用到 400/500/600/700）。
// 只保留一个文件：可变字体本身覆盖全部用到的字重，无需再单独声明 Regular。
const miSans = localFont({
  src: [
    {
      path: "../public/fonts/MiSansVF.woff2",
      weight: "400 700",
      style: "normal",
    },
  ],
  variable: "--font-mi-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "2027成都工业学院宜宾校区曲秋书院元旦跨年晚会",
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
      </body>
    </html>
  );
}
