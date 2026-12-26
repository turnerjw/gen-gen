import {createFileRoute} from "@tanstack/react-router";

import {MarkdownDoc} from "@/components/markdown-doc";
import rawMd from "@/content/docs/kubb-plugin.md?raw";

export const Route = createFileRoute("/docs/kubb-plugin")({
  component: () => <MarkdownDoc raw={rawMd} />,
});
