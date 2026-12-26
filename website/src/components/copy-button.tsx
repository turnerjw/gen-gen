import {useEffect, useState} from "react";

import {Button} from "@/components/ui/button";

interface CopyButtonProps {
  text: string;
  /** What the button copies, for screen readers. The visible label is only "Copy". */
  what: string;
  className?: string;
}

export function CopyButton({text, what, className}: CopyButtonProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={!text}
      className={className}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => setCopied(true));
      }}
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy"}</span>
      <span className="sr-only"> {what}</span>
    </Button>
  );
}
