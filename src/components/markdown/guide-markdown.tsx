import "server-only";
import Markdown, { type Components } from "react-markdown";
import { isExternalHref } from "@/lib/markdown";
import { cn } from "@/lib/utils";

const linkClass = "text-primary underline underline-offset-4";

const components: Components = {
  h1: ({ children }) => <h3 className="mt-2 text-base font-semibold">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-2 text-base font-semibold">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-1 text-sm font-semibold">{children}</h4>,
  h4: ({ children }) => <h4 className="mt-1 text-sm font-semibold">{children}</h4>,
  h5: ({ children }) => <h4 className="mt-1 text-sm font-semibold">{children}</h4>,
  h6: ({ children }) => <h4 className="mt-1 text-sm font-semibold">{children}</h4>,
  p: ({ children }) => <p>{children}</p>,
  ul: ({ children }) => <ul className="flex list-disc flex-col gap-1.5 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="flex list-decimal flex-col gap-1.5 pl-5">{children}</ol>,
  li: ({ children }) => <li className="pl-1">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
  em: ({ children }) => <em className="italic">{children}</em>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-border pl-4 text-muted-foreground italic">
      {children}
    </blockquote>
  ),
  a: ({ children, href }) =>
    !href?.trim() ? (
      <span>{children}</span>
    ) : isExternalHref(href) ? (
      <a href={href} target="_blank" rel="noopener noreferrer" className={linkClass}>
        {children}
      </a>
    ) : (
      <a href={href} className={linkClass}>
        {children}
      </a>
    ),
  hr: () => <hr className="border-border" />,
  code: ({ children }) => (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-sm">{children}</code>
  ),
};

export function GuideMarkdown({
  children,
  className,
}: {
  children: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-3 leading-relaxed", className)}>
      <Markdown skipHtml disallowedElements={["img"]} components={components}>
        {children}
      </Markdown>
    </div>
  );
}
