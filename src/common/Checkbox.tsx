import type { InputHTMLAttributes, ReactNode } from "react";

/** A native checkbox in its label, so the whole line can be tapped. Base UI adds nothing to it. */
export function Checkbox({ label, ...input }: { label: ReactNode } & Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "className">) {
  return (
    <label className="ui-checkbox">
      <input type="checkbox" {...input} />
      <span>{label}</span>
    </label>
  );
}
