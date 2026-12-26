import { pesos } from "../../../shared/money";
import { parseProduct } from "../domain";

/** A stored product as it is read, for choosing between two. */
export function ProductValue({ value }: { value: string }) {
  const product = parseProduct(value);
  if (!product) return <b>No se puede mostrar</b>;
  const { sku, category, description, model, cost, price, minimum, active } = product;
  return (
    <dl className="product-value">
      {([
        ["Descripción", description],
        ["SKU", sku || "Sin dato"],
        ["Categoría", category || "Sin dato"],
        ["Modelo", model || "Sin dato"],
        ["Costo", cost === null ? "Sin costo" : pesos(cost)],
        ["Precio", pesos(price)],
        ["Existencia mínima", minimum || "Sin aviso"],
        ["Estado", active ? "Activo" : "Desactivado"],
      ] as const).map(([label, shown]) => (
        <div key={label}><dt>{label}</dt><dd>{shown}</dd></div>
      ))}
    </dl>
  );
}
