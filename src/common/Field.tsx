import { Field as Base } from "@base-ui/react/field";
import type { ComponentProps, ReactNode } from "react";

/** Label, input, hint and error, linked for screen readers. Errors come from the surrounding Base UI `Form`, by `name`. */
export function Field({ name, label, hint, ...input }: { name: string; label: ReactNode; hint?: ReactNode } & Omit<ComponentProps<typeof Base.Control>, "name" | "className">) {
  return (
    <Base.Root name={name} className="ui-field">
      <Base.Label>{label}</Base.Label>
      <Base.Control className="ui-input" {...input} />
      {hint && <Base.Description className="ui-hint">{hint}</Base.Description>}
      <Base.Error className="ui-error" />
    </Base.Root>
  );
}
