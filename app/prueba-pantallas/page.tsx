import { readFileSync } from "node:fs";
import { PruebaPantallas } from "./prueba";

/** SOLO en la rama `prueba/pantallas-nube`: no se une a nada. */
export default function Pagina() {
  return <PruebaPantallas sql={readFileSync("supabase/migrations/001_base.sql", "utf8")} />;
}
