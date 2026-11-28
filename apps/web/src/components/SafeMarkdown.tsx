import { renderSafeMarkdown } from "@/lib/content-sanitize";

export function SafeMarkdown({ source }: { source: string }) {
  if (!source) return null;
  return (
    <div
      className="prose prose-md"
      dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(source) }}
    />
  );
}
