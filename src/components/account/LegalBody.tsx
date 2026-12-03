/**
 * Plain text with "## Heading" lines and blank-line paragraphs, drawn as a page.
 * A heading may sit directly above its paragraph with no blank line between.
 */
export default function LegalBody({ body }: { body: string }) {
  const blocks = body.trim().split(/\n{2,}/);
  const parts: { kind: "h" | "p"; text: string }[] = [];
  for (const b of blocks) {
    if (b.startsWith("## ")) {
      const nl = b.indexOf("\n");
      parts.push({ kind: "h", text: (nl === -1 ? b : b.slice(0, nl)).slice(3).trim() });
      if (nl !== -1 && b.slice(nl + 1).trim()) parts.push({ kind: "p", text: b.slice(nl + 1).trim() });
    } else {
      parts.push({ kind: "p", text: b });
    }
  }
  return (
    <div className="flex flex-col gap-3 text-[15px] leading-relaxed text-[var(--c-text)]">
      {parts.map((p, i) =>
        p.kind === "h" ? (
          <h2
            key={i}
            id={p.text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}
            className="font-heading scroll-mt-20 pt-3 text-[18px] font-bold"
          >
            {p.text}
          </h2>
        ) : (
          <p key={i} className="whitespace-pre-wrap">
            {p.text}
          </p>
        ),
      )}
    </div>
  );
}
