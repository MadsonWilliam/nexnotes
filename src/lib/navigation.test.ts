import { describe, expect, it } from "vitest";
import { back, emptyNav, forget, forward, visit } from "./navigation";
import { fuzzyScore, snippetParts } from "./fuzzy";

describe("back/forward", () => {
  it("works like a browser", () => {
    let s = visit(visit(visit(emptyNav, "a"), "b"), "c");
    const b1 = back(s)!;
    expect(b1.id).toBe("b");
    s = b1.state;
    expect(back(s)!.id).toBe("a");
    expect(forward(s)!.id).toBe("c");
    s = visit(s, "d"); // opening another drops "c" ahead
    expect(forward(s)).toBeNull();
    expect(s.stack).toEqual(["a", "b", "d"]);
    expect(visit(s, "d")).toBe(s); // same note: no new entry
  });

  it("a note sent to the Trash disappears from the history", () => {
    const s = forget(visit(visit(visit(emptyNav, "a"), "b"), "c"), "b");
    expect(s.stack).toEqual(["a", "c"]);
    expect(s.index).toBe(1);
    expect(forget(visit(emptyNav, "a"), "a")).toEqual({ stack: [], index: -1 });
  });
});

describe("fuzzy title match", () => {
  it("finds letters in order, accent-free, best first", () => {
    expect(fuzzyScore("pagnt", "Pausa do agente")).not.toBeNull();
    expect(fuzzyScore("config", "Configuração da impressora")).not.toBeNull();
    expect(fuzzyScore("configuracao", "Configuração")).not.toBeNull();
    expect(fuzzyScore("xyz", "Pausa do agente")).toBeNull();
    const exact = fuzzyScore("agente", "Pausa do agente")!;
    const loose = fuzzyScore("agnt", "Pausa do agente")!;
    expect(exact).toBeGreaterThan(loose);
  });

  it("splits snippets into plain and highlighted parts", () => {
    expect(snippetParts("…ver o servidor de banco")).toEqual([
      { text: "…ver o ", hit: false },
      { text: "servidor", hit: true },
      { text: " de ", hit: false },
      { text: "banco", hit: true },
    ]);
    expect(snippetParts("")).toEqual([]);
  });
});
