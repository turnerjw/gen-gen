import type {ComponentPropsWithoutRef} from "react";

/** A link that opens in a new tab and says so to screen readers. */
export function ExternalLink({children, ...props}: ComponentPropsWithoutRef<"a">) {
  return (
    <a {...props} target="_blank" rel="noreferrer">
      {children}
      <span className="sr-only"> (opens in new tab)</span>
    </a>
  );
}
