import {Checkbox as BaseCheckbox} from "@base-ui/react/checkbox";
import type {ReactNode} from "react";

interface CheckboxProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  children: ReactNode;
}

export function Checkbox({checked, onCheckedChange, children}: CheckboxProps) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-docs-text">
      <BaseCheckbox.Root
        checked={checked}
        onCheckedChange={(next) => onCheckedChange(next)}
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border-2 border-control data-[checked]:border-primary data-[checked]:bg-primary"
      >
        <BaseCheckbox.Indicator className="text-foreground">
          <svg viewBox="0 0 12 12" className="block h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <path d="M2 6.5 4.8 9 10 3" />
          </svg>
        </BaseCheckbox.Indicator>
      </BaseCheckbox.Root>
      {children}
    </label>
  );
}
