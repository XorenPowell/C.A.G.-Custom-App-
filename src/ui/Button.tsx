import type { ButtonHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "danger" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

/** Maps a variant and size to the token classes. Every size is at least 44px tall. */
export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "md"): string {
  const v =
    variant === "primary"
      ? "btn btn-primary"
      : variant === "danger"
        ? "btn btn-danger"
        : variant === "ghost"
          ? "btn border-transparent bg-transparent shadow-none"
          : "btn";
  const s = size === "lg" ? "ui-btn-lg" : size === "sm" ? "btn-sm" : "ui-btn-md";
  return `${v} ${s}`;
}

export default function Button({
  variant = "secondary",
  size = "md",
  className = "",
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }) {
  return <button type={type} className={`${buttonClass(variant, size)} ${className}`.trim()} {...rest} />;
}
