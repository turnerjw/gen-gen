import * as React from "react";
import {cva, type VariantProps} from "class-variance-authority";

import {cn} from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap border-2 font-bold uppercase tracking-button no-underline transition-colors disabled:pointer-events-none disabled:opacity-50",
  {
    variants: {
      variant: {
        /** The main action of a dark page. */
        primary: "border-primary bg-primary text-foreground hover:border-background hover:bg-background",
        /** Everything else on a dark page. */
        outline:
          "border-control bg-transparent text-docs-text hover:border-primary hover:bg-primary hover:text-foreground",
        /** For the red panels. */
        dark: "border-foreground bg-foreground text-background hover:bg-background hover:text-foreground",
        darkOutline: "border-foreground bg-transparent text-foreground hover:bg-foreground hover:text-background",
      },
      size: {
        default: "min-h-10 px-5 py-2 text-xs",
        sm: "min-h-8 px-3 py-1 text-[11px]",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({className, variant, size, type = "button", ...props}, ref) => {
    return <button type={type} className={cn(buttonVariants({variant, size}), className)} ref={ref} {...props} />;
  },
);
Button.displayName = "Button";

export {Button, buttonVariants};
