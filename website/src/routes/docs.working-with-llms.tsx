import {createFileRoute} from "@tanstack/react-router";

import {MarkdownDoc} from "@/components/markdown-doc";
import rawMd from "@/content/docs/working-with-llms.md?raw";

export const Route = createFileRoute("/docs/working-with-llms")({
  component: () => <MarkdownDoc raw={rawMd} />,
});
