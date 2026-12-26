# Hockey card scanner

A phone tool for hockey card collectors and flippers. Take or upload a photo of a
binder page or a single card. It outlines each card, reads the printed text to
suggest a name, links you to sold prices, works out profit after selling fees,
and drafts an eBay listing.

It is free and runs entirely in the browser. There is no backend, no API key and
no account, and photos never leave the device.

## Run it

```
node serve.mjs          # http://localhost:8080
```

Any static file server works, since the app is just `index.html`, `js/` and
`vendor/`. To use it on a phone, host the folder on any HTTPS static host (GitHub
Pages works). "Scan a photo" works everywhere; "Use camera" (live outlines)
needs HTTPS or localhost.

## How it works

- `js/detect.js` finds the cards: it separates them from the background, fits a
  four-corner outline to each, and splits a binder page along its pocket seams.
  If it gets the count wrong, "Cards in this photo" forces a 1, 4, 9 or 12 card
  layout.
- Each card is flattened and read with Tesseract OCR (bundled in
  `vendor/tesseract`, about 15 MB, loaded on the first scan). `js/read.js` turns
  the text into a name using only what is printed: player, season, set, card
  number, serial number, rookie mark and slab grade.
- Every scanned name is marked "Check this name" until you edit or confirm it.

## Pricing rules

The app never produces a price itself. You tap through to eBay sold listings or
SportsCardsPro with the card name filled in, then enter what you found:

- A price only counts once it is labelled as a recent sale, a price guide, an
  asking price or your own number.
- A sale, guide or asking price without an `https://` source link is flagged.
- Asking prices carry a warning that sold prices are often lower.

## Storage

The last scan (`hcs-scan`), saved cards (`hcs-saved`) and fee settings (`hcs`)
are kept in the browser's localStorage on that device.

## Known limits

- OCR reads plain printed text. Stylised logos, foil, glare through sleeves and
  sideways cards often come back empty or partial, so expect to type some names.
- The card finder needs some contrast between cards and what is behind them.
- Tested with generated card images only, not yet with real card photos.
