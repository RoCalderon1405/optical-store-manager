import { Field as Base } from "@base-ui/react/field";
import type { ComponentProps, ReactNode } from "react";

export type FieldProps = { name: string; label: ReactNode; hint?: ReactNode; warning?: ReactNode; action?: ReactNode } & Omit<ComponentProps<typeof Base.Control>, "name" | "className">;

/** Label, input, hint and error, linked for screen readers. Errors come from the surrounding Base UI `Form`, by `name`. */
export function Field({ name, label, hint, warning, action, ...input }: FieldProps) {
  const control = <Base.Control className="ui-input" {...input} />;
  return (
    <Base.Root name={name} className="ui-field">
      <Base.Label>{label}</Base.Label>
      {action ? <div className="ui-control">{control}{action}</div> : control}
      {hint && <Base.Description className="ui-hint">{hint}</Base.Description>}
      {/* Something to check that does not stop saving. An alert, so it is read out when it appears. */}
      {warning && <Base.Description className="ui-warning" role="alert">{warning}</Base.Description>}
      <Base.Error className="ui-error" role="alert" />
    </Base.Root>
  );
}
