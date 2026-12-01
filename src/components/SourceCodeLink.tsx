import { ExternalLink } from "lucide-react";

const repository = "https://github.com/questrelay/questrelay.github.io";

export function SourceCodeLink({ addon = false }: { addon?: boolean }) {
  return (
    <a className="source-code-link" href={addon ? `${repository}/tree/main/addon` : repository}
      target="_blank" rel="noopener noreferrer">
      {addon ? "Addon source on GitHub" : "Source code on GitHub"}
      <ExternalLink size={13} aria-hidden="true" />
    </a>
  );
}
