import type { Artifact } from "./types";

const FORMATS = new Map([
  ["python", "py"], ["python3", "py"], ["py", "py"], ["java", "java"],
  ["javascript", "js"], ["js", "js"], ["jsx", "jsx"], ["typescript", "ts"],
  ["ts", "ts"], ["tsx", "tsx"], ["sql", "sql"], ["rust", "rs"], ["go", "go"],
  ["kotlin", "kt"], ["c", "c"], ["cpp", "cpp"], ["c++", "cpp"], ["csharp", "cs"],
  ["html", "html"], ["css", "css"], ["json", "json"], ["yaml", "yaml"], ["yml", "yml"],
  ["bash", "sh"], ["shell", "sh"], ["sh", "sh"], ["markdown", "md"], ["md", "md"],
]);

export function canvasFilename(artifact: Pick<Artifact, "title" | "language" | "type">) {
  const ext = artifact.type === "code" || artifact.type === "document"
    ? FORMATS.get(artifact.language?.trim().toLowerCase() ?? "") ?? "txt"
    : "txt";
  const title = artifact.title.trim();
  const withoutExt = title.toLowerCase().endsWith("." + ext) ? title.slice(0, -(ext.length + 1)) : title;
  let stem = Array.from(withoutExt.normalize("NFKC").replace(/[^\p{L}\p{N}_-]+/gu, "-"))
    .slice(0, 64).join("").replace(/^[-_]+|[-_]+$/g, "") || "ether-01-artifact";
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(stem)) stem = "ether-01-" + stem;
  return stem + "." + ext;
}
