"""Fills a TEST NexNotes database with N realistic notes (measure.ps1 -Notes).

Usage: python -I scripts/seed-notes.py <path to nexnotes.db> <count>
Only ever pointed at a temporary data folder (NEXNOTES_DATA_DIR), never the owner's notes.
The schema already exists (the app created it); the FTS index fills itself by trigger.
"""

import sqlite3
import sys
import time
import uuid

TEMPLATE = """Nota de teste {i} #cliente{tag}

Texto comum com acentuação, uma lista e um bloco de código.

- primeiro item
- segundo item com **negrito** e ==marca-texto==
- [ ] tarefa pendente

```powershell
Get-ChildItem -Path C:/temp -Recurse | Where-Object Length -gt 1MB
```

> [!NOTE]
> Um aviso no meio da nota {i}.

{filler}
"""


def main() -> None:
    path, count = sys.argv[1], int(sys.argv[2])
    if "__e2e_tmp__" not in path.replace("\\", "/"):
        raise SystemExit("recusado: só em pasta de teste (__e2e_tmp__)")
    now = int(time.time() * 1000)
    conn = sqlite3.connect(path)
    rows = []
    for i in range(count):
        body = TEMPLATE.format(i=i, tag=i % 25, filler="Parágrafo de enchimento. " * (10 + i % 40))
        title = f"Nota de teste {i} #cliente{i % 25}"
        at = now - (count - i) * 60_000
        rows.append((uuid.uuid4().hex, title, body, len(body), at, at, at))
    with conn:
        conn.executemany(
            "INSERT INTO notes (id, title, body, char_count, created_at, updated_at, last_opened_at)"
            " VALUES (?, ?, ?, ?, ?, ?, ?)",
            rows,
        )
    print(f"{count} notas inseridas")


if __name__ == "__main__":
    main()
