import { Field as Base } from "@base-ui/react/field";
import type { ComponentProps, ReactNode } from "react";

export type FieldProps = { name: string; label: ReactNode; hint?: ReactNode; action?: ReactNode } & Omit<ComponentProps<typeof Base.Control>, "name" | "className">;

/** Label, input, hint and error, linked for screen readers. Errors come from the surrounding Base UI `Form`, by `name`. */
export function Field({ name, label, hint, action, ...input }: FieldProps) {
  const control = <Base.Control className="ui-input" {...input} />;
  return (
    <Base.Root name={name} className="ui-field">
      <Base.Label>{label}</Base.Label>
      {action ? <div className="ui-control">{control}{action}</div> : control}
      {hint && <Base.Description className="ui-hint">{hint}</Base.Description>}
      <Base.Error className="ui-error" role="alert" />
    </Base.Root>
  );
}
