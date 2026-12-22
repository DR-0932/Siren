import { type JSX } from "react";

// Mark inline text as code while preserving the caller’s styling.
export function Code({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}): JSX.Element {
  return <code className={className}>{children}</code>;
}
