# Finding the gear of a genre

How a genre's gear is searched, counted and filed. `CLAUDE.md` holds the rules for the data; this is the method, and what it
has got wrong before. The tool is `scripts/gear.mjs` (usage in its header).

## When

- **A new genre:** always, in the same pull request. `npm run validate` fails without its entry in `data/gear-review.json`.
- **A genre whose definition, date, artists or family changes:** look at `node scripts/gear.mjs status <id>`. If its gear was never
  searched, search it now; if it was, check that what is filed still fits. `status --since origin/main` lists the genres a branch
  changed that have not been searched.
- **The genres from before December 2026:** `node scripts/gear.mjs status` says how many are left and which are best linked. They are
  filled in when the owner asks, six at a time.

An honest "nothing found" is a result. It is recorded with what was searched, so nobody searches it again.

## How

1. **Look at what is there.** `status <id>` lists what is filed, what was left out and why, and the gear of the genres it is linked
   to. Those are leads, not findings. Do not propose a piece again that was left out unless you have something new.
2. **Key Gear first.** Search for pages that say a piece shaped the genre's sound: the genre's Wikipedia page, the piece's own page,
   histories, producers explaining the style. For studio gear that every genre used (reverb, tape, a harmonizer) this is the only way:
   counting misses it. Search by the piece as well as by the genre.
3. **Then count, where there are enough artists who describe their gear.**
   ```bash
   node scripts/gear.mjs start <genre> <folder>     # its artists, and the nearest comparison group already used
   node scripts/gear.mjs fetch <folder>             # NODE_USE_ENV_PROXY=1 in a cloud session
   node scripts/gear.mjs scan <folder>              # candidates
   node scripts/gear.mjs read <folder> <gear>       # every match in context: judge each one
   node scripts/gear.mjs file <folder>              # additions.json, for scripts/merge-additions.mjs
   ```
   `scripts/gear-pages.json` holds addresses for about 1,800 artists from earlier surveys. They were found by script, by the artist's name:
   leads, not sources, and some are about someone else of that name. Add the good pages you find.
   `words <gear>` shows what a piece is looked for by. When you add a piece, see that its bare model name is there (`MORE` in the script).
4. **Index the artists.** Everyone surveyed for the genre needs an entry in `data/artist-index.json` (`artistIndex` in the additions file);
   `file` adds those who have none. The comparison artists do not.
5. **File** what passes: `merge-additions.mjs` takes gear with genres and links in one file. Then `npm run validate` and
   `node scripts/check-sources.mjs --since origin/main`.
6. For a batch, show the owner the shortlist before filing: what each piece rests on, and what you would leave out.

## What makes a count fair

- 12 to 25 acts plainly of the genre, and at least 30 of the same years that are not. At least 3 users, and at least twice the rate
  elsewhere. An act that names fewer than two pieces says nothing about gear: drop it, on both sides alike.
- **Search both sides the same way.** Reading five pages an act here and one there favours the genre. So does finding the genre's users
  through articles about the piece. Of 77 counts the owner had
  approved by the end of 2026, seven fell in the independent check, most of them because users elsewhere had been missed.
- **With album credits, read all the albums.** Flute passed for Sophisti-Pop on two albums an act (9 of 27 against 7 of 55) and failed
  on nearly all of them (14 of 55).
- Take acts of the genre out of the comparison: check Wikipedia's page and list, and `data/artist-index.json`. Write down who was left out.
  Of the 74 acts first gathered for Post-Punk, 15 were post-punk themselves.
- Count the gear of the genre's own years, not today's pedalboard, and compare with acts of the same years:
  1990s shoegaze against today's rigs made every rack unit look special.
- A count that would fail with one or two more users elsewhere is not finished. Search again before showing it.

## What goes wrong when reading

- About a quarter of the matches a script finds are false: related-article links, a shop's menu, an advert, a wish ("I'd love a"), something
  sold before the record, another player. Read each one, including those a checker adds.
- One magazine page may cover several players. Check whose section a passage is in; `check-sources` cannot.
- Search model numbers and misspellings: "555" and "301 echo unit" are Roland tape echoes, "JC-120" a Jazz Chorus, "Farfisia" a Farfisa.
- A phrase quoted from an interview belongs to the speaker, not to the magazine.
- A note may not say more than its page. Most faults found in checks were notes that did: a guess given as fact, a wrong cause, "usually"
  where the page says "often".
- A solo interview by a member is not evidence for the band.

## Where to look

- Guitars: Guitar.com's rig diagrams (some are pictures only), Premier Guitar's Rig Rundowns, Guitar World, Guitar Player, MusicRadar.
- Synths and studios: Attack Magazine's My Studio, MusicRadar, Sound on Sound, Tape Op, MusicTech.
- The 1980s: mu:zines (muzines.co.uk), by far the best. Its terms allow short credited quotes but not crawling: fetch the articles you
  need, slowly, and leave its search script alone.
- Wikipedia's album pages for who played what. It refuses quick requests: 1.5 seconds apart.
- These refuse automated visits, so leave them alone and quote other pages: Equipboard, Bandcamp Daily, DJ Mag, Spin, uDiscover, Far Out,
  zZounds, Reverb, xlr8r.com, allaboutjazz.com, kvraudio.com.

Downloaded pages stay in the survey's folder, outside the repository: they are not ours to publish.
