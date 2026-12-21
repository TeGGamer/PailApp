import assert from "node:assert/strict";
import { test } from "node:test";
import { litrosAMl } from "../lib/db/unidades";
import { verificarEnvasado, type EntradaEnvasado } from "../lib/verificador-envasado";

const entrada: EntradaEnvasado = {
  litrosLote: 1, mermaFermentadorLitros: 0.01, umbralPct: "1.00",
  envases: [{ tipo: "botella", cantidad: 3, volumenMl: litrosAMl(0.33), unidadEnCaja: null, unidadesPorCaja: null }],
};

test("0,33 L por tres son 990 ml y la igualdad con el umbral no pide confirmación", () => {
  const r = verificarEnvasado(entrada);
  assert.equal(r.resumen.envasadoMl, 990);
  assert.equal(r.resumen.mermaEnvasadoMl, 0);
  assert.equal(r.ok, true);
});

test("la merma negativa bloquea y se conserva aunque se confirme el umbral", () => {
  const r = verificarEnvasado({ ...entrada, litrosLote: 0.99, confirmarUmbral: true });
  assert.equal(r.resumen.mermaEnvasadoMl, -10);
  assert.ok(r.bloqueos.length);
  assert.equal(r.ok, false);
});

test("las cajas cuentan por unidad y superar el umbral exige confirmar", () => {
  const caja: EntradaEnvasado = { ...entrada, umbralPct: "0.99", envases: [
    { tipo: "caja", cantidad: 1, volumenMl: 330, unidadEnCaja: "botella", unidadesPorCaja: 3 },
  ] };
  const r = verificarEnvasado(caja);
  assert.equal(r.ok, false);
  assert.equal(r.requiereConfirmacion, true);
  assert.equal(r.resumen.mermaTotalPct, "1.00");
  assert.equal(verificarEnvasado({ ...caja, confirmarUmbral: true }).ok, true);
});
