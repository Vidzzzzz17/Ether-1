export const MAX_SOURCE_BYTES = 48000;
export type PreviewDocument = { name: string; text: string };
type Source = { name: string; text: string; start: number; end: number };
const common = new Set("what is are was were the a an to how why when where who and or of for in on from by this that my i does do with explain tell summarize summary document file text show relevant excerpts sources find".split(" "));
const words = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(x => !common.has(x) && x.length > 1);

export function selectSources(question: string, doc: PreviewDocument): Source[] {
  const keys = new Set(words(question));
  const general = /\b(summar(?:y|ize|ise)|overview|relevant excerpts|key points)\b/i.test(question);
  const name = doc.name.replace(/[\x00-\x1f\x7f]/g, "").slice(0, 100) || "Attachment";
  const lines = doc.text.replace(/\r\n?/g, "\n").split("\n");
  const chunks: Source[] = [];
  lines.forEach((line, index) => {
    const clean = line.trim();
    for (let i = 0; i < clean.length; i += 300)
      chunks.push({ name, text: clean.slice(i, i + 300), start: index + 1, end: index + 1 });
  });
  const ranked = chunks.map((source, index) => ({
    source, index, score: [...new Set(words(source.text))].filter(word => keys.has(word)).length,
  }));
  const found = ranked.filter(row => row.score > 0).sort((a, b) => b.score - a.score || a.index - b.index);
  // General summaries get a bounded sample. Otherwise never silently cite a no-match.
  return (found.length ? found : general || !keys.size ? ranked : []).slice(0, 3).map(row => row.source);
}
