import { parseStore } from "../domain";
import { BrandMark } from "./BrandMark";

/** A stored brand as it is seen, for choosing between two: its colours and its logo. */
export function BrandValue({ value }: { value: string }) {
  const { brand } = parseStore(undefined, value);
  if (!brand) return <b>No se puede mostrar</b>;
  return (
    <div className="brand-value">
      {([["Principal", brand.primary], ["Acento", brand.accent]] as const).map(([name, color]) => (
        <p key={name}><span aria-hidden="true" style={{ background: color }} />{name} {color}</p>
      ))}
      {brand.logo ? <BrandMark store={{ name: null, brand, phone: null, timeZone: null, address: null }} /> : <p>Sin logo</p>}
    </div>
  );
}
