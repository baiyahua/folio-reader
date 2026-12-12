$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
$fixtureDirectory = Join-Path (Split-Path -Parent $PSScriptRoot) 'tests\fixtures'
New-Item -ItemType Directory -Path $fixtureDirectory -Force | Out-Null
$fixturePath = Join-Path $fixtureDirectory 'folio-test.epub'
$entries = [ordered]@{
    'mimetype' = 'application/epub+zip'
    'META-INF/container.xml' = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
    'OEBPS/content.opf' = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="bookid"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="bookid">folio-ui-fixture</dc:identifier><dc:title>Folio Test Book</dc:title><dc:creator>Folio</dc:creator><dc:language>en</dc:language><meta name="cover" content="cover-image"/></metadata><manifest><item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/><item id="chapter1" href="chapter01.xhtml" media-type="application/xhtml+xml"/><item id="chapter2" href="chapter02.xhtml" media-type="application/xhtml+xml"/><item id="cover-image" href="cover.png" media-type="image/png"/></manifest><spine toc="ncx"><itemref idref="chapter1"/><itemref idref="chapter2"/></spine></package>'
    'OEBPS/toc.ncx' = '<?xml version="1.0"?><ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="folio-ui-fixture"/></head><docTitle><text>Folio Test Book</text></docTitle><navMap><navPoint id="chapter1" playOrder="1"><navLabel><text>A quiet beginning</text></navLabel><content src="chapter01.xhtml"/></navPoint><navPoint id="chapter2" playOrder="2"><navLabel><text>The next page</text></navLabel><content src="chapter02.xhtml"/></navPoint></navMap></ncx>'
    'OEBPS/chapter01.xhtml' = '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>A quiet beginning</title></head><body><h1>A quiet beginning</h1><p>This original book exists to test the Folio library.</p></body></html>'
    'OEBPS/chapter02.xhtml' = '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>The next page</title></head><body><h1>The next page</h1><p>Less scrolling. More reading.</p></body></html>'
    'OEBPS/cover.png' = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aHAAAAABJRU5ErkJggg=='
}
$entries['OEBPS/content.opf'] = $entries['OEBPS/content.opf'].Replace('<manifest>', '<manifest><item id="stylesheet" href="styles/book.css" media-type="text/css"/><item id="illustration" href="images/morning.svg" media-type="image/svg+xml"/>')
$entries['OEBPS/styles/book.css'] = 'h1 { letter-spacing: -0.02em; } .chapter-lead { font-style: italic; } .chapter-number { font-family: sans-serif; font-size: 10px; letter-spacing: 0.2em; text-transform: uppercase; } figure { margin: 2em 0; } figcaption { font-family: sans-serif; font-size: 11px; text-align: center; } .chapter-image { width: 100%; } blockquote { font-style: italic; }'
$entries['OEBPS/images/morning.svg'] = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="220" viewBox="0 0 640 220"><rect width="640" height="220" fill="#e3e8db"/><circle cx="510" cy="60" r="30" fill="#c4b38d"/><path d="M0 165Q130 115 260 160T640 145V220H0Z" fill="#a8b59a"/><path d="M0 190Q200 140 390 185T640 175V220H0Z" fill="#758969"/><path d="M72 170V95H118V170M85 95V80H104V95M150 170V120H190V170" stroke="#526447" fill="none" stroke-width="3"/></svg>'
$entries['OEBPS/chapter01.xhtml'] = @'
<html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><title>A quiet beginning</title><link rel="stylesheet" type="text/css" href="styles/book.css"/><meta http-equiv="refresh" content="0;url=https://folio-external.invalid/refresh"/></head><body>
<p class="chapter-number">Chapter one</p><h1>A quiet beginning</h1>
<p class="chapter-lead">A book is a small invitation to look at an ordinary day with a little more attention.</p>
<p>The morning begins with familiar choices: a cup of coffee, a walk to the station, a few minutes beside a window. None of these moments looks remarkable on its own. Yet each contains a decision about what deserves our time, what we are willing to exchange, and what we hope to carry into the rest of the day.</p>
<p>Reading asks us to slow that exchange. For a while, the next message can wait. An idea takes the place of a notification, and a paragraph offers enough space to follow a thought to its end. The useful question is not how many pages we can finish, but what we notice while we are here.</p>
<blockquote>Attention is a choice we make again, one sentence at a time.</blockquote>
<figure><img class="chapter-image" src="images/morning.svg" alt="A quiet morning landscape"/><figcaption>An ordinary morning, seen a little differently.</figcaption></figure>
<p>A clear reading space should preserve the things that matter: the words, their order, and the small details that make an argument understandable. Images and notes belong beside those words, not in a separate world. When a sentence sends us to <a href="chapter02.xhtml#next-section">the next page</a>, we should be able to follow it and return without losing our place.</p>
<p>Consider a familiar purchase. The price tells us something, but never everything. A short queue may be worth more than a small discount. A nearby shop may save an hour. A durable object may cost less over a year than something cheap that must be replaced. These are ways of reading the world, just as carefully as we read a book.</p>
<p>The chapters in this original test publication are deliberately simple. Their purpose is to give the reader real paragraphs, an illustration, a stylesheet, and links to explore. They do not reproduce text from a published work.</p>
<p><a href="https://folio-external.invalid/example">An external reference</a></p>
<script>window.parent.__folioBookScriptRan = true;</script>
<img src="cover.png" width="1" height="1" alt="" onload="window.parent.__folioBookEventRan = true;"/>
<iframe src="https://folio-external.invalid/frame"></iframe>
</body></html>
'@
$entries['OEBPS/chapter02.xhtml'] = @'
<html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><title>The next page</title><link rel="stylesheet" type="text/css" href="styles/book.css"/></head><body>
<p class="chapter-number">Chapter two</p><h1 id="next-section">The next page</h1>
<p class="chapter-lead">A good question can travel further than a quick answer.</p>
<p>There is no single right pace for reading. Some pages invite a pause; others are best understood by moving forward and coming back. What matters is that the book remains easy to navigate, so curiosity can choose the route.</p>
<p>Small observations often lead to larger ideas. A queue outside a bakery can tell a story about scarcity. A shared table can reveal how people make room for one another. An empty hour can become a chance to learn something that will be useful much later.</p>
<h2>Making room for a thought</h2><p>The point of a quiet interface is to leave room for the book. A note should be available when we need it, a link should lead somewhere understandable, and the next paragraph should always feel close at hand. This paragraph includes a <a href="#note-1">short note</a> to test that a reference inside the same section still works.</p>
<p>When we return to the beginning, we may see a different argument than the one we first noticed. The text has not changed, but our attention has. That is one reason a well-loved book can remain interesting for years.</p>
<blockquote>Less scrolling. More reading.</blockquote>
<aside id="note-1"><h2>A short note</h2><p>This is an original footnote for the reading test. It lives in the same document as the reference above.</p></aside>
<p><a href="chapter01.xhtml">Return to the first section</a></p>
</body></html>
'@
$fixtureStream = [System.IO.File]::Create($fixturePath)
$archive = [System.IO.Compression.ZipArchive]::new($fixtureStream, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($name in $entries.Keys) {
        $entry = $archive.CreateEntry($name, [System.IO.Compression.CompressionLevel]::NoCompression)
        $bytes = if ($name.EndsWith('.png')) { [Convert]::FromBase64String($entries[$name]) } else { [System.Text.Encoding]::UTF8.GetBytes($entries[$name]) }
        $entryStream = $entry.Open()
        try { $entryStream.Write($bytes, 0, $bytes.Length) } finally { $entryStream.Dispose() }
    }
} finally {
    $archive.Dispose()
    $fixtureStream.Dispose()
}
Write-Output $fixturePath
