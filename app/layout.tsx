import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { variablesEstampa } from "@/lib/brand/estampa";
import "./globals.css";
import "@/components/estampa/estampa.css";

const besley = localFont({
  src: [
    {
      path: "../node_modules/@fontsource-variable/besley/files/besley-latin-wght-normal.woff2",
      weight: "400 900",
      style: "normal",
    },
    {
      path: "../node_modules/@fontsource-variable/besley/files/besley-latin-wght-italic.woff2",
      weight: "400 900",
      style: "italic",
    },
  ],
  variable: "--font-besley",
  display: "swap",
});

const libreFranklin = localFont({
  src: "../node_modules/@fontsource-variable/libre-franklin/files/libre-franklin-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  variable: "--font-libre-franklin",
  display: "swap",
});

const DESCRIPCION =
  "Calculadora cervecera gratis para cocinar en altura: receta (OG, IBU, SRM, ABV), agua de empaste, sales, corrector de pH con ácido fosfórico o láctico, cronómetro de hervor, carbonatación y costos en pesos.";

export const metadata: Metadata = {
  title: "Bitácora de Olla · Calculadora cervecera de TapHaus",
  description: DESCRIPCION,
  applicationName: "Bitácora de Olla",
  keywords: [
    "calculadora cervecera",
    "cerveza artesanal",
    "corrector de pH",
    "ácido fosfórico",
    "agua de empaste",
    "IBU en altura",
    "Colombia",
  ],
  openGraph: {
    type: "website",
    locale: "es_CO",
    siteName: "TapHaus",
    title: "Bitácora de Olla · Calculadora cervecera",
    description: DESCRIPCION,
  },
  twitter: {
    card: "summary",
    title: "Bitácora de Olla · Calculadora cervecera",
    description: DESCRIPCION,
  },
  formatDetection: { telephone: false },
  // PWA: se instala y abre sin conexión (public/manifest.webmanifest + public/sw.js)
  manifest: "/manifest.webmanifest",
  icons: {
    icon: [{ url: "/icon.svg", type: "image/svg+xml" }],
    apple: [{ url: "/iconos/apple-touch-icon.png", sizes: "180x180" }],
  },
  appleWebApp: { capable: true, title: "Bitácora", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#1b2a22",
  colorScheme: "light",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="es"
      className={`${besley.variable} ${libreFranklin.variable} dark h-full antialiased`}
      style={variablesEstampa()}
    >
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
