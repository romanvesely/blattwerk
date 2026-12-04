// Differential test: HTML built from our positioned spans must equal markdown-it's HTML.
import { describe, it, expect } from 'vitest'
import { parseInline, walkSpans, type Refs } from '../src/editor/inline'
import { spansToHtml } from '../src/editor/inline-html'
import { md } from '../src/editor/md'

const CASES: string[] = [
  // plain
  'plain text', '', ' leading and trailing ', 'a\nb', 'a \nb', 'a  \nb', 'a   \n   b', 'a\\\nb', 'a\t\nb',
  // emphasis basics
  '*em*', '_em_', '**strong**', '__strong__', '***x***', '___x___', '**_x_**', '_**x**_', '*__x__*',
  '***strong** em*', '***em* strong**', '**strong *em***', '*em **strong***', '****x****', '*****x*****',
  '*a **b** c*', '**a *b* c**', '*a *b* c*', '**a **b** c**', '* not em *', '*not em *', '* not em*',
  'a*b*c', 'a_b_c', 'snake_case_name', '__init__', '_foo_bar_', 'foo_bar_', '*foo_bar*', '_foo*bar_',
  'a * b * c', 'a ** b ** c', '**foo bar **', '** foo bar**', '*(*foo*)*', '_(_foo_)_', '**foo*', '*foo**',
  '**foo**bar', '__foo__bar', 'foo**bar**', 'foo__bar__', '*foo*bar', '_foo_bar', 'пр_ив_ет', '*$*alpha.',
  '*£*bravo.', '*€*charlie.', '_"foo"_', '*"foo"*', '**"foo"**', '*foo\nbar*', '_foo\nbar_', '*a `*`*',
  '_a `_`_', '**a<http://foo.bar/?q=**>', '__a<http://foo.bar/?q=__>', '*a [b*](c)', '[*a](b)*', '*[a*](b)',
  '**a [b**](c)', 'x *a* y *b* z', '*a*b*c*', '***', '* * *', '_ _ _', '__', '**', '*',
  '*foo *bar baz*', '**foo **bar baz**', 'foo***bar***baz', 'foo******bar*********baz', '*foo**bar**baz*',
  '*foo**bar*', '**foo*bar*baz**', '*foo [bar](/url)*', '**foo [bar](/url)**', '*foo\n*bar', 'a**"foo"**',
  // strikethrough (markdown-it: exactly pairs of ~~)
  '~~strike~~', '~single~', '~~~three~~~', '~~a~~~', '~~~a~~', 'a~~b~~c', '~~ spaced ~~', '~~**x**~~',
  '**~~x~~**', '~~a *b~~ c*', '~~~~a~~~~', '~~a~~ ~~b~~', '~~~~~a~~~~~', 'x ~~~ y',
  // code
  '`code`', '``code``', '`` a`b ``', '` a `', '`  `', '` `', '``', '`a``b`', '`a\nb`', '`foo', '``foo`',
  '`foo``bar``', '*`x*`', '`*x*`', '**`a`**', '`a` `b`', '```a``b```', 'x`', '\\`a`', '`a\\`b`',
  '``` ``` ```', '`a  b`', '` a b `',
  // escapes
  '\\*not em\\*', '\\_x\\_', '\\\\', '\\a', '\\ ', '\\[x](y)', '[x\\](y)', '\\`code`', 'a\\', '\\&amp;',
  '\\<span>', '\\#', '\\~\\~x~~', '\\**x**', '\\!', '\\😀', 'tab\\\tafter',
  // entities
  '&amp;', '&copy;', '&#35;', '&#x22;', '&#X22;', '&#0;', '&#1234567;', '&nosuch;', '&amp', '& amp;',
  '&ouml;rger', 'x&nbsp;y', '&#xD800;', '`&amp;`', '[&amp;](/a&amp;b)', '&ThisIsNotDefined;', '&MadeUpEntity;',
  // links
  '[link](/url)', '[link](/url "title")', "[link](/url 'title')", '[link](/url (title))', '[link](<a b>)',
  '[link]()', '[link](<>)', '[](./x)', '[link](/my url)', '[link](foo\nbar)', '[a](<b)c>)', '[link](\\(foo\\))',
  '[link](foo(and(bar)))', '[link](foo(and(bar))', '[link](foo\\)\\:)', '[link](#fragment)', '[link](javascript:alert(1))',
  '[link](/url "title "and" title")', '[link](   /uri\n  "title"  )', '[link] (/uri)', '[link [foo [bar]]](/uri)',
  '[link] bar](/uri)', '[link [bar](/uri)', '[link \\[bar](/uri)', '[link *foo **bar** `#`*](/uri)',
  '[foo [bar](/uri)](/uri)', '[foo *[bar [baz](/uri)](/uri)*](/uri)', '*[foo*](/uri)', '[foo *bar](baz*)',
  '[foo `](/uri)`', '[foo<http://example.com/?search=](uri)>', '[a](b) [c](d)', '[`a`](b)', '[a`b](c)`',
  '[a](b "t\\"q")', '[a](b \'t\')', '[a](<b> "c")', '[a](b"c")', '[x](y))', '[[x](y)]', '[![i](s)](l)',
  '[a](ftp://x.y)', '[a](mailto:a@b.c)', '[a](%20 "x")', '[a](ä)', '[a](http://ä.de/ü?x=1&y=2)',
  // images
  '![alt](/img.png)', '![alt](/img.png "t")', '![a *b* `c`](/i)', '![a [b](c)](/i)', '![](/i)', '![a\nb](/i)',
  '![![x](y)](z)', '![a](b', '!\\[a](b)', '![a]', '!', '![a](<b c>)', '![a  \nb](/i)',
  // autolinks
  '<http://foo.bar.baz>', '<https://foo.bar/test?q=hello&id=22&boolean>', '<irc://foo.bar:2233/baz>',
  '<MAILTO:FOO@BAR.BAZ>', '<a+b+c:d>', '<made-up-scheme://foo,bar>', '<localhost:5001/foo>', '<http://foo.bar/baz bim>',
  '<http://example.com/\\[\\>', '<foo@bar.example.com>', '<foo+special@Bar.baz-bar0.com>', '<foo\\+@bar.example.com>',
  '<>', '< http://foo.bar >', '<m:abc>', '<foo.bar.baz>', 'http://example.com', 'foo@bar.example.com',
  '<javascript:alert(1)>', '<http://ä.de>',
  // inline html
  '<a><bab><c2c>', '<a/><b2/>', '<a  /><b2\ndata="foo" >', '<a foo="bar" bam = \'baz <em>"</em>\'\n_boolean zoop:33=zoop:33 />',
  'Foo <responsive-image src="foo.jpg" />', '<33> <__>', '<a h*#ref="hi">', '<a href="hi\'> <a href=hi\'>',
  '< a><\nfoo><bar/ >', '<a href=\'bar\'title=title>', '</a></foo >', '</a href="foo">', 'foo <!-- this is a\ncomment - with hyphen -->',
  'foo <!-- not a comment -- two hyphens -->', 'foo <!--> foo -->', 'foo <!---> foo -->', 'foo <?php echo $a; ?>',
  'foo <!ELEMENT br EMPTY>', 'foo <![CDATA[>&<]]>', 'foo <a href="&ouml;">', 'foo <a href="\\*">', '<a href="\\"">',
  '<span>*x*</span>', '<b>**b**</b>', '<!-- unclosed', 'x <!-- a --> *y*', '<em>a', '<?x', '<!DOCTYPE html>',
  // hard breaks
  'foo  \nbar', 'foo\\\nbar', 'foo       \nbar', 'foo  \n     bar', '*foo  \nbar*', '`code  \nspan`',
  '<a href="foo  \nbar">', 'foo\\', 'foo  ', '### foo\\', 'a\\\n\\\nb', '**a**  \nb',
  // mixed
  'Ein Absatz mit **fett**, *kursiv*, `code` und [link](https://example.org).',
  '**fett *und kursiv***, a * b, snake_case_name',
  'Text mit [**fettem `code` link**](http://x.y "T") und ~~weg~~.',
  '*a* **b** ***c*** `d` [e](f) ![g](h) <i@j.k> &amp; \\* ~~l~~',
  '**Wichtig:** siehe [Doku](./doku.md#abschnitt) und `npm run dev`.',
  '_Hinweis_: Datei `a_b_c.md` öffnen, *nicht* __b_c__.',
  'Preis: 5 * 3 = 15, 2 ** 3 = 8',
  'Pfad C:\\Users\\x\\*.md',
  '1 < 2 > 0 & so',
  '[a]: not a def inline',
  '*a\n**b**\nc*',
  'x <span class="y">z</span> **w**',
  // emoji short codes (text for markdown-it, spans for us: must not change anything around them)
  ':smile: *a:tada:* _:+1:_ \\:smile: `:smile:` [:rose:](x) :smiley_cat:_a_ :nope:',
]

/** Known differences to markdown-it. Each entry: input -> reason. Keep empty when possible. */
const EXCEPTIONS: Record<string, string> = {}

const REF_CASES: string[] = [
  '[foo]', '[foo][]', '[Foo][BAR]', '[bar][foo]', '[foo] [bar]', '[nope]', '[nope][foo]', '[foo][nope]',
  '![foo]', '![Foo][]', '![x][bar]', '[*foo* bar]', '[[foo]]', '[foo][bar][baz]', '[foo]: /x', '[ẞ]', '[`foo`]',
  '[foo\nbar]', '[link [foo]][bar]', '*[foo]*', '[foo](/inline)', '[foo]()', '[foo] (/x)', '[foo]\n[bar]',
  '[bar][]x', '[foo][ bar ]', '[foo][b\\]r]',
]
const REF_DEFS = '[foo]: /url "Title"\n[bar]: /b\n[baz]: <x y>\n[ẞ]: /sz\n[b\\]r]: /esc\n[link [foo]]: /no\n'

function check(src: string, refs?: Refs) {
  const env = refs ? { references: refs } : {}
  const expected = md.renderInline(src, env)
  const spans = parseInline(src, 0, src.length, refs)
  const actual = spansToHtml(src, 0, src.length, spans)
  return { expected, actual, spans }
}

describe('inline tokenizer equals markdown-it', () => {
  it('has at least 150 cases', () => {
    expect(CASES.length + REF_CASES.length).toBeGreaterThanOrEqual(150)
  })
  for (const src of CASES) {
    const name = JSON.stringify(src)
    if (EXCEPTIONS[src]) {
      it.skip(`${name} (exception: ${EXCEPTIONS[src]})`, () => {})
      continue
    }
    it(name, () => {
      const { expected, actual } = check(src)
      expect(actual).toBe(expected)
    })
  }
})

describe('with reference definitions', () => {
  const env: { references?: Refs } = {}
  md.parse(REF_DEFS, env)
  for (const src of REF_CASES) {
    it(JSON.stringify(src), () => {
      const { expected, actual } = check(src, env.references)
      expect(actual).toBe(expected)
    })
  }
})

describe('random inputs', () => {
  // deterministic pseudo-random strings over the characters that matter
  let seed = 12345
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  const ALPHA = ['*', '*', '_', '_', '~', '`', '[', ']', '(', ')', '!', '\\', '<', '>', '&', 'a', 'b', ' ', ' ', '\n', 'x:', '"', '#', ';', 'amp']
  const inputs: string[] = []
  for (let i = 0; i < 1500; i++) {
    const n = 2 + Math.floor(rnd() * 14)
    let s = ''
    for (let k = 0; k < n; k++) s += ALPHA[Math.floor(rnd() * ALPHA.length)]
    inputs.push(s)
  }
  it('1500 random strings', () => {
    const bad: string[] = []
    for (const s of inputs) {
      const { expected, actual } = check(s)
      if (expected !== actual) bad.push(JSON.stringify(s))
    }
    expect(bad).toEqual([])
  })
})

describe('span positions', () => {
  it('markup and content ranges are consistent', () => {
    const all = [...CASES]
    for (const src of all) {
      const spans = parseInline(src)
      walkSpans(spans, (s) => {
        expect(s.from).toBe(s.open[0])
        expect(s.to).toBe(s.close[1])
        expect(s.open[1]).toBeLessThanOrEqual(s.close[0])
        for (const c of s.children) {
          expect(c.from).toBeGreaterThanOrEqual(s.open[1])
          expect(c.to).toBeLessThanOrEqual(s.close[0])
        }
      })
    }
  })
  it('reports markup for ***x***', () => {
    const src = '***x***'
    const [em] = parseInline(src)
    expect(em.kind).toBe('em')
    expect(em.open).toEqual([0, 1])
    expect(em.close).toEqual([6, 7])
    const [strong] = em.children
    expect(strong.kind).toBe('strong')
    expect(strong.open).toEqual([1, 3])
    expect(strong.close).toEqual([4, 6])
  })
  it('works on a sub-range (heading content)', () => {
    const src = '## *a* b ##'
    const spans = parseInline(src, 3, 8)
    expect(spans.map((s) => [s.kind, s.from, s.to])).toEqual([['em', 3, 6]])
  })
  it('link has href, nested code', () => {
    const src = '[a `b`](/u "t")'
    const [l] = parseInline(src)
    expect(l).toMatchObject({ kind: 'link', href: '/u', title: 't', open: [0, 1], close: [6, 15] })
    expect(l.children[0]).toMatchObject({ kind: 'code', open: [3, 4], close: [5, 6], text: 'b' })
  })
})
