export type Clause = { title: string; text: string };

/**
 * Splits the stored agreement into the parts a customer confirms one by one.
 * The Local Admin writes it as a title line, an opening paragraph, then numbered
 * headings ("1. The service") each followed by its paragraph. The opening
 * becomes the first part, each numbered heading starts another. Text with no
 * numbered headings stays whole as a single part, so nothing is ever dropped.
 */
export function splitAgreement(body: string): Clause[] {
  const opening: string[] = [];
  const parts: { title: string; lines: string[] }[] = [];

  for (const line of body.trim().split(/\r?\n/)) {
    const heading = /^\s*\d+\.\s+(\S.*)$/.exec(line);
    if (heading) parts.push({ title: heading[1].trim(), lines: [] });
    else (parts.at(-1)?.lines ?? opening).push(line);
  }

  if (!parts.length) return [{ title: "Customer agreement", text: body.trim() }];

  const [title, ...intro] = opening;
  const introText = intro.join("\n").trim();
  const clauses = parts.map((p) => ({ title: p.title, text: p.lines.join("\n").trim() }));
  return introText ? [{ title: title.trim(), text: introText }, ...clauses] : clauses;
}
