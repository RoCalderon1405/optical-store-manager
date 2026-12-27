import type { Store } from "../domain";
import "./brand.css";

/** The logo of the store, or its name as text while there is none. */
export function BrandMark({ store }: { store: Store }) {
  const name = store.name ?? "Gestor óptica";
  const logo = store.brand?.logo;
  if (!logo) return <span className="brand-name">{name}</span>;
  return <img className="brand-logo" data-tone={logo.tone} src={`data:image/png;base64,${logo.png}`} alt={name} />;
}
