# Code

Inline: `x = 1`, mit Backticks: `` a ` b ``.

```
Zaun ohne Sprache
```

```js
const gruss = (name) => `Hallo ${name}`;
console.log(gruss("Welt"));
```

```python
def fib(n):
    return n if n < 2 else fib(n - 1) + fib(n - 2)
```

```rust
fn main() {
    println!("Blattwerk");
}
```

~~~css
body { color: #b48ead; }
~~~

````md
```js
verschachtelter Zaun
```
````

```json
{ "farbe": "rosa", "werte": [1, 2, 3] }
```

```yaml
a: 1
b: [x, y]
```

```bash
echo "Shell" | tr a-z A-Z
```

```html
<p class="x">Hallo</p>
```

```sql
SELECT * FROM blumen WHERE farbe = 'rosa';
```

```unbekannt
Unbekannte Sprache
```

    Eingerückter Codeblock
    mit vier Leerzeichen

```js
// sehr lange Zeile ohne Umbruch
const lang = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
```
