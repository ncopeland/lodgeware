import { renderSafeMarkdown } from "@/lib/content-sanitize";

export function SafeMarkdown({ source, compact = false }: { source: string; compact?: boolean }) {
  if (!source) return null;
  return (
    <div
      className={compact ? "safe-md" : "prose prose-md"}
      dangerouslySetInnerHTML={{ __html: renderSafeMarkdown(source) }}
    />
  );
}
