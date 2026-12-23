import type { ButtonHTMLAttributes } from "react";

/** A native button: Base UI adds nothing to it. */
export function Button({ variant = "outline", className = "", ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "solid" | "outline" | "text" }) {
  // An attribute, not a class: Tailwind has its own `outline` class.
  return <button type="button" {...rest} data-variant={variant} className={`ui-button ${className}`} />;
}
