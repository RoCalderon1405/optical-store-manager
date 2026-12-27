import { pesos } from "../../../shared/money";
import { type CashCount, differenceOf } from "../domain";

/** In words: the color is never the only sign. `starting` is the point of departure: it differs from nothing. */
export function differenceWords(count: CashCount, starting: boolean) {
  if (starting) return "Punto de partida";
  const difference = differenceOf(count);
  return difference > 0 ? `Sobran ${pesos(difference)}` : difference < 0 ? `Faltan ${pesos(-difference)}` : "Cuadra";
}
