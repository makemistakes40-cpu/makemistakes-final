import type { ReactNode } from "react";

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    /^\*\*[^*]+\*\*$/.test(part) ? <strong key={index}>{part.slice(2, -2)}</strong> : part.replace(/`/g, "")
  );
}

/** Shows Nova's simple formatting: paragraphs, lists and bold words. */
export default function NovaText({ text }: { text: string }) {
  const blocks: ReactNode[] = [];
  let items: string[] = [];
  let ordered = false;
  const closeList = () => {
    if (items.length === 0) return;
    const List = ordered ? "ol" : "ul";
    blocks.push(
      <List key={blocks.length} className={`space-y-1 pl-5 ${ordered ? "list-decimal" : "list-disc"}`}>
        {items.map((item, index) => (
          <li key={index}>{inline(item)}</li>
        ))}
      </List>
    );
    items = [];
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const item = /^(?:([-*•])|\d+[.)])\s+(.+)$/.exec(line);
    if (item) {
      const isOrdered = !item[1];
      if (isOrdered !== ordered) closeList();
      ordered = isOrdered;
      items.push(item[2]);
      continue;
    }
    if (!line) continue;
    closeList();
    blocks.push(<p key={blocks.length}>{inline(line.replace(/^#{1,4}\s+/, ""))}</p>);
  }
  closeList();
  return <div className="space-y-2 break-words">{blocks}</div>;
}
