import { Select } from "../../../common/Select";
import { type Method, METHODS } from "../domain";

const OPTIONS = METHODS.map((m) => ({ value: m, label: m }));

export function MethodSelect({ value, onChange }: { value: Method; onChange: (method: Method) => void }) {
  return (
    <div className="ui-field">
      <span className="label" aria-hidden="true">Forma de pago</span>
      <Select label="Forma de pago" value={value} options={OPTIONS} onValueChange={(v) => onChange(v as Method)} />
    </div>
  );
}
