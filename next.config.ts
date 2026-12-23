import fs from "fs";
import path from "path";
import type { NextConfig } from "next";
import { exigirValoresAceptados } from "./lib/nube/config";

// Con una variable de Supabase que no sea la aceptada no se compila: quedaría dentro de la app.
exigirValoresAceptados();

// En el PC de desarrollo node_modules es un enlace simbólico a la carpeta superior:
// Turbopack necesita ver esa carpeta. En un servidor de despliegue no hace falta.
const nodeModulesEsEnlace = (() => {
  try {
    return fs.lstatSync(path.join(__dirname, "node_modules")).isSymbolicLink();
  } catch {
    return false;
  }
})();

// Sitio 100 % estático: `npm run build` genera la carpeta out/ y no hay servidor en runtime.
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
  allowedDevOrigins: ["192.168.40.27", "127.0.0.1"],
  // Sin valor quedan como texto vacío y no como una lectura al ejecutar: así el compilador puede quitar
  // entero el código de la nube (`components/bitacora/cuenta.tsx`).
  env: {
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL ?? "",
    NEXT_PUBLIC_SUPABASE_LLAVE: process.env.NEXT_PUBLIC_SUPABASE_LLAVE ?? "",
  },
  ...(nodeModulesEsEnlace ? { turbopack: { root: path.resolve(__dirname, "..") } } : {}),
};

export default nextConfig;
