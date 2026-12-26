import type {ReactNode} from "react";

import {useScrollable} from "@/lib/use-scrollable";
import {cn} from "@/lib/utils";

interface ScrollAreaProps {
  /** Names the area once it can be focused. */
  label: string;
  className?: string;
  children: ReactNode;
}

/** Content that scrolls on its own, by keyboard too. */
export function ScrollArea({label, className, children}: ScrollAreaProps) {
  const [ref, scrollable] = useScrollable<HTMLDivElement>();
  return (
    <div
      ref={ref}
      className={cn("overflow-auto", className)}
      {...(scrollable ? {tabIndex: 0, role: "group", "aria-label": label} : {})}
    >
      {children}
    </div>
  );
}
