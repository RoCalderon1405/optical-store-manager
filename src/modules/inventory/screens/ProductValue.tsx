import { pesos } from "../../../shared/money";
import { parseProduct, type ProductDraft } from "../domain";

/** A product in words, for choosing between two and for what changed under a form. */
export const productRows = ({ sku, category, description, model, cost, price, minimum, active }: ProductDraft) =>
  [
    ["Descripción", description],
    ["SKU", sku || "Sin dato"],
    ["Categoría", category || "Sin dato"],
    ["Modelo", model || "Sin dato"],
    ["Costo", cost === null ? "Sin costo" : pesos(cost)],
    ["Precio", price === null ? "Sin precio" : pesos(price)],
    ["Existencia mínima", minimum || "Sin aviso"],
    ["Estado", active ? "Activo" : "Desactivado"],
  ] as const;

/** A stored product as it is read, for choosing between two. */
export function ProductValue({ value }: { value: string }) {
  const product = parseProduct(value);
  if (!product) return <b>No se puede mostrar</b>;
  return (
    <dl className="product-value">
      {productRows(product).map(([label, shown]) => <div key={label}><dt>{label}</dt><dd>{shown}</dd></div>)}
    </dl>
  );
}
