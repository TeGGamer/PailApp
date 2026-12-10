/**
 * Compila el motor Rust a WebAssembly y genera el puente JS.
 *   salida: lib/motor-rust/motor.js (+ .d.ts) y public/motor/motor_bg.wasm
 * Requisitos: Rust con el target wasm32-unknown-unknown y wasm-bindgen-cli 0.2.130
 *   rustup target add wasm32-unknown-unknown
 *   cargo install wasm-bindgen-cli --version 0.2.130 --locked
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// fileURLToPath: la carpeta tiene espacios («Taphaus Proyect») y .pathname los dejaba en %20
const raiz = fileURLToPath(new URL("..", import.meta.url));
const correr = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: raiz, stdio: "inherit", shell: process.platform === "win32" });
  if (r.status !== 0) {
    console.error(`\nFalló: ${cmd} ${args.join(" ")}`);
    process.exit(r.status ?? 1);
  }
};

correr("cargo", [
  "build",
  "--manifest-path", "motor/Cargo.toml",
  "--target", "wasm32-unknown-unknown",
  "--release",
  "--features", "wasm",
]);
correr("wasm-bindgen", [
  "--target", "web",
  "--out-dir", "lib/motor-rust",
  "--out-name", "motor",
  "motor/target/wasm32-unknown-unknown/release/motor_cervecero.wasm",
]);
// El .wasm se sirve desde public/: se quita la ruta por defecto, que el empaquetador intentaría resolver
const puente = join(raiz, "lib", "motor-rust", "motor.js");
const codigo = readFileSync(puente, "utf8");
const original = "module_or_path = new URL('motor_bg.wasm', import.meta.url);";
if (!codigo.includes(original)) {
  console.error("wasm-bindgen cambió su salida: revisa scripts/compilar-motor.mjs");
  process.exit(1);
}
writeFileSync(puente, codigo.replace(original, 'throw new Error("Falta la ruta de motor_bg.wasm");'));
mkdirSync(join(raiz, "public", "motor"), { recursive: true });
rmSync(join(raiz, "public", "motor", "motor_bg.wasm"), { force: true });
renameSync(join(raiz, "lib", "motor-rust", "motor_bg.wasm"), join(raiz, "public", "motor", "motor_bg.wasm"));
console.log("Motor Rust listo: public/motor/motor_bg.wasm");
