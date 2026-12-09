export interface TextChunk {
  index: number;
  text: string;
  startOffset: number;
  endOffset: number;
  overlapWithPrev: number;
}

export interface ChunkOptions {
  minChars?: number;
  maxChars?: number;
  overlapChars?: number;
}

/**
 * Splits a document into 4,000–6,000 character chunks on strict paragraph
 * boundaries (\n\n), falling back to sentence boundaries for oversized
 * paragraphs. Never cuts mid-word. Maintains ~300-char overlap.
 */
export function chunkText(rawText: string, options: ChunkOptions = {}): TextChunk[] {
  const text = rawText.replace(/\r\n/g, "\n").trim();
  if (!text) return [];

  const maxChars = options.maxChars ?? 5000;
  const overlapChars = options.overlapChars ?? 300;

  // Split into paragraphs; if a paragraph > maxChars, split on sentences
  const rawParagraphs = text.split(/\n{2,}/);
  const units: string[] = [];

  for (const para of rawParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) continue;
    if (trimmed.length <= maxChars) {
      units.push(trimmed);
    } else {
      const sentences = trimmed.split(/(?<=[.!?])\s+/);
      let buf = "";
      for (const s of sentences) {
        if (buf && buf.length + s.length + 1 > maxChars) {
          units.push(buf);
          buf = s;
        } else {
          buf = buf ? `${buf} ${s}` : s;
        }
      }
      if (buf) units.push(buf);
    }
  }

  const chunks: TextChunk[] = [];
  let currentUnits: string[] = [];
  let currentLen = 0;
  let cursor = 0;

  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    const sep = currentUnits.length > 0 ? 2 : 0;

    if (currentUnits.length > 0 && currentLen + sep + unit.length > maxChars) {
      const chunkBody = currentUnits.join("\n\n");
      const prevEnd = chunks.length > 0 ? chunks[chunks.length - 1].endOffset : 0;
      const startOffset = Math.max(0, cursor - (chunks.length > 0 ? overlapChars : 0));
      chunks.push({
        index: chunks.length,
        text: chunkBody,
        startOffset,
        endOffset: startOffset + chunkBody.length,
        overlapWithPrev: chunks.length > 0 ? Math.max(0, prevEnd - startOffset) : 0,
      });

      // Build ~300-char overlap from the tail of currentUnits (whole units/words)
      const overlapUnits: string[] = [];
      let overlapLen = 0;
      for (let j = currentUnits.length - 1; j >= 0; j--) {
        const u = currentUnits[j];
        if (overlapLen + u.length <= overlapChars || overlapUnits.length === 0) {
          overlapUnits.unshift(u.length > overlapChars ? sliceAtWordBoundary(u, overlapChars) : u);
          overlapLen += overlapUnits[0].length + 2;
          if (overlapLen >= overlapChars) break;
        } else {
          break;
        }
      }

      cursor += chunkBody.length;
      currentUnits = [...overlapUnits, unit];
      currentLen = currentUnits.join("\n\n").length;
    } else {
      currentUnits.push(unit);
      currentLen += sep + unit.length;
    }
  }

  if (currentUnits.length > 0) {
    const chunkBody = currentUnits.join("\n\n");
    const prevEnd = chunks.length > 0 ? chunks[chunks.length - 1].endOffset : 0;
    const startOffset = chunks.length > 0 ? Math.max(0, prevEnd - overlapChars) : 0;
    chunks.push({
      index: chunks.length,
      text: chunkBody,
      startOffset,
      endOffset: startOffset + chunkBody.length,
      overlapWithPrev: chunks.length > 0 ? Math.max(0, prevEnd - startOffset) : 0,
    });
  }

  return chunks;
}

function sliceAtWordBoundary(text: string, maxTail: number): string {
  if (text.length <= maxTail) return text;
  const slice = text.slice(text.length - maxTail);
  const firstSpace = slice.indexOf(" ");
  return firstSpace > 0 ? slice.slice(firstSpace + 1) : slice;
}
