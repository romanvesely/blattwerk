# Diagramme

```mermaid
graph TD
  A[Start] --> B{Blüte?}
  B -->|ja| C[Rosa]
  B -->|nein| D[Warten]
```

```mermaid
sequenceDiagram
  Alice->>Bob: Hallo
  Bob-->>Alice: Hallo zurück
```

```mermaid
pie title Farben
  "Rosa" : 5
  "Flieder" : 3
  "Lila" : 2
```

```sequence
Alice->Bob: Hallo Bob
Note right of Bob: Bob denkt nach
Bob-->Alice: Hallo Alice
```

```flow
st=>start: Start
op=>operation: Gießen
cond=>condition: Trocken?
e=>end: Ende
st->op->cond
cond(yes)->op
cond(no)->e
```

```mermaid
graph TD
  A --> 
```
