import type { Metadata } from "next";
import { Inter, Playfair_Display } from "next/font/google";
import CookieConsentBanner from "@/components/cookies/CookieConsentBanner";
import { SITE_URL } from "@/lib/siteUrl";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
});

const playfair = Playfair_Display({
  subsets: ["latin"],
  variable: "--font-serif",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "MakeMistakes | Build a real product as a student",
  description:
    "Take one product from a real problem to launch and do a piece of the work of all 14 roles behind it. For students and freshers. No coding needed.",
  openGraph: {
    siteName: "MakeMistakes",
    type: "website",
    images: ["/assets/makemistakes-logo.png"],
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/icon.png", type: "image/png" },
    ],
    apple: "/apple-icon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${playfair.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col bg-[#FAF9F5] text-zinc-900 selection:bg-teal-500/20 selection:text-teal-900">
        <CookieConsentBanner />
        {children}
      </body>
    </html>
  );
}
