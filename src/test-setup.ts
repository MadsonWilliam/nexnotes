// jsdom has no layout: ProseMirror asks for rects when it focuses or scrolls.
// Give it empty ones so the tests exercise the editor without layout errors.
const emptyRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
const emptyRect = () => new DOMRect(0, 0, 0, 0);

for (const proto of [Element.prototype, Range.prototype, Text.prototype as unknown as Element]) {
  if (!("getClientRects" in proto)) Object.defineProperty(proto, "getClientRects", { value: emptyRects, configurable: true });
  if (!("getBoundingClientRect" in proto)) Object.defineProperty(proto, "getBoundingClientRect", { value: emptyRect, configurable: true });
}
if (!document.elementFromPoint) document.elementFromPoint = () => null;
