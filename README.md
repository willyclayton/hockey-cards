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
- The player name is checked against `data/players.json`, a list of 6,439 NHL
  players from 1979-80 on. It fixes OCR misspellings and can fill in a first
  name when a card prints only a surname that belongs to one player. It never
  replaces a first name that is printed on the card.
- `data/cards.json` is a checklist of 34,547 cards in 124 sets. When you open a
  card, every checklist card for that player is listed (narrowed by any year, set
  or number that was read) and one tap fills in the full name. If the scan read
  the player, season and number and they point to one card, it is filled in
  automatically.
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

## Player list sources

`node tools/build-players.mjs <Master.csv> <players.csv>` rebuilds the list from:

- The Hockey Databank (players through 2017-18). The information used herein was
  obtained free of charge from and is copyrighted by the Hockey Databank project.
  For more information about the Hockey Databank project please visit
  http://sports.groups.yahoo.com/group/hockey-databank
- Puck Nightly open data, CC BY 4.0, https://pucknightly.com (current and recent
  players).

## Checklist source and coverage

`node tools/build-cards.mjs <file-list.txt> [reference.json]` rebuilds the
checklist from the public catalog at https://github.com/jaredquinn88-byte/nhl-card-db
(card records are read from its image filenames, plus its scraped, unverified
reference list for sets it has no images of). That repository has no licence
file; only the card facts are used here, none of its images.

Coverage is uneven: strong for 1989-90 to 1999-00 and 2017-18 to 2025-26, thin
for 2000 to 2016, and nothing before 1989. Base sets mostly; few inserts and no
parallels. A card that isn't on the checklist can still be typed in by hand.

## Tested on real photos

Run against real photos from the nhl-card-db repository (not stored here):

- 37 phone photos of single cards on a table (300 px wide, with glare): the card
  was outlined in all 37 and the player's full name read on 23, surname on 3 more.
- 49 catalog scans, one per set (about 250 px wide): a name was read on 14.

Both sets are far smaller than a real phone photo, which should read better.
Binder pages have only been tested with generated images.

## Known limits

- OCR reads plain printed text. Stylised logos, foil, glare through sleeves and
  sideways cards often come back empty or partial, so expect to type some names.
- Set logos are rarely read, so the set usually comes from picking the card on
  the checklist.
- Loose cards at a strong angle are outlined with an upright box.
