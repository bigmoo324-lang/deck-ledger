# Deck Ledger

A local-first Commander deck-strength tracker. Log pods and winners; the app fits ratings for every player and deck from the full game history (seeds as priors, uncertainty shown, deck updates handled as new versions).

All data stays on your device (browser localStorage) and is saved automatically after every change. Use More > Export backup now and then as a safety copy. On iPhone, add to Home Screen first and use only that icon (Safari and the Home Screen app keep separate data).

## Host on GitHub Pages
1. Create a new public repository (e.g. `deck-ledger`) and upload every file in this folder to its root.
2. Settings > Pages > Build and deployment > Deploy from a branch > `main` / `(root)` > Save.
3. After a minute, open `https://<your-username>.github.io/deck-ledger/` on your phone.
4. iPhone: Share > Add to Home Screen. Android: menu > Install app / Add to Home screen.

The site is public, but it contains only the app code. Your games never leave your device.

## Luck: who went first and mulligans
Logging, viewing and editing a game all use one page: a card per seat (tap it to pick the player, then their deck, in one picker; tap 🏆 for the winner), plus two optional pages that cover every seat at once: First & mulligans, and How the decks felt. On a saved game every change saves straight away, with Undo. First player and mulligans are optional. The app learns how much going first and taking two or more mulligans matter from the games that record them. Stats shows the learned effects; More > Luck and table size sets how they are used.

Mulligans have three modes. "Decks only" (default): a deck is not blamed for a bad opening hand, but each player's skill keeps their own mulligan habits; ratings are fitted in two stages (decks with mulligans allowed for, then players with those decks held fixed), and a known mulligan shifts the odds only by how far it differs from that player's usual rate. "Decks and players" forgives both. "Nothing" ignores mulligans.

In "Decks only", a deck is still held responsible for mulliganing more (or less) than its pilots usually do: each deck's 2+ mulligan rate is compared with its pilots' usual rates, shrunk heavily towards no difference (as if from 15 extra seats at exactly their rate), so a deck only carries this once it has plenty of recorded games. A player's general mulligan rate stays with the player.

On First & mulligans your own seat also has "Close call: Keep / Ship" (Ship appears once you mulligan): tick them when a keep or a ship was a near thing. Stats > Close calls compares how those games went with your 6-card-or-fewer games, as odds against what the players and decks alone predict. If close keeps do better than going to six cards, keeping them is right. It needs roughly 30 of each before the ranges say much.

How the decks felt: Weaker / As expected / Stronger for each deck still uncertain, compared with its rating when you first tap it. Each tap is a light nudge worth about one game; As expected holds the deck near that rating. Go by how the deck played, not who won. Taps can be changed or cleared later.

History groups games by day: tap a day for its summary (your record against what was expected, how your skill and decks moved, everyone's wins, and the day's highlights). Filters narrow it to your games, a player, a deck, a table size or your wins/losses. A game page shows one comment when something notable happened (an upset, winning from a deep mulligan, a long streak or drought ending, a deck's first win, the weakest deck winning, and so on); ordinary games get none, and any game can carry a written note. Player and deck pages show their latest games the same way, with a link to all of them on a filtered games page.

Duplicate decks: creating a deck whose name or commander matches one its owner already has (including Playgroup names and partner pairs) asks whether to use the existing one. Edit deck > Merge into another deck combines two entries for the same deck: games, feel taps and logged updates move across, the target keeps its estimate (or takes the other's if it has none), and Undo is offered straight afterwards. Decks that met in the same game can't be merged. A deck page also points out a likely duplicate (same owner, same name or commander, never in the same game) with Merge… and They're different buttons. When a new version of the app has been uploaded, an open app shows "A new version of Deck Ledger is ready · Reload".

A "patch" file (it has `"deckLedgerPatch": 1` at the top) fills in who went first and mulligans on games you already have, matched by game and player. Import it like a backup. It only fills blanks: a game where you have recorded either yourself keeps your values, and nothing else changes, so importing it again is harmless.

## Who goes first
On a new game, 🎲 Pick who goes first (also on First & mulligans) picks a seat at random, guests included, after a short roll so the table can watch. Games where first was picked this way are marked (firstRandom on that seat); choosing first by hand clears the mark.

## Table size
In 4- and 5-player pods the gaps between seats count for less than in 3-player pods (3-player is the reference). The app learns by how much in the background (`worker.js`): it predicts each big-pod game from all the others and finds the factor that makes those predictions honest, starting from "no difference". It re-learns after every five new 4-player or three new 5+-player games. 6+-player pods share the 5-player factor. Stats shows the learned values; More > Luck and table size switches it off.

## Estimates and hindsight
Each estimate records when it was set (estimates made before this feature are stamped the first time the new version opens). Editing the estimate of a deck you have played against asks first: results are already in its rating, so only change it for something new you have learned, such as the list. Stats > Fresh test of your estimates scores your estimates on games logged after they were set, which no hindsight can touch.

Torn between two neighbouring thirds? After picking one, tap "Torn? Go halfway to" and the other: the estimate goes exactly in between (e.g. B2 high/B3 low = 3.00). Keep the usual confidence; being torn between neighbours adds very little uncertainty.

Fine-tune…, under the bracket chips, sets an exact rating (to 0.01) and your own uncertainty in brackets (the presets are about ±0.21 know it well, ±0.35 fairly sure, ±0.53 rough guess, with the default settings). Tapping a bracket, third or preset button goes back to the presets. A deck with a custom value shows it on its page, e.g. "B2 high (2.70) · ±0.25 brackets".

## Which deck should I bring?
On the Log a game screen, once you and at least one opponent are seated, "Which of my decks fits this table?" ranks your decks: by win chance (decks and players), or by deck power only (rating gap to the table's average deck, ignoring who is playing). Unknown opponent decks use the player's usual level, else the average of their decks. Tap a deck to put it in your seat.

## Backups
Your data lives only in this browser. More > Export backup opens the share sheet (or downloads the file): save it to iCloud Drive, Google Drive or an email to yourself. After five or more games and two weeks without a backup, the Decks screen shows a reminder (dismiss it for a week with the cross).

## Commanders and art
`commanders.json` lists every card that can be a commander (from Scryfall: name, card id, colour identity). Typing a commander or an opponent's deck name suggests matches, and each deck stores its commander's card id to show its art, which loads from Scryfall's image servers when online. Existing decks are matched automatically. More > Commander art hides it. Deck Ledger is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.

To refresh the list (new sets), fetch `https://api.scryfall.com/cards/search?q=is:commander&unique=cards&order=name` page by page and save `[name, id without dashes, colour identity]` for each card.

## Updating
Upload the new files over the old ones. The service worker (`sw.js`) keeps the app working offline; its cache name changes with each release so phones pick up the new version the next time the app is opened online.

## Brackets (December 2026)
Data is stored on the December 2026 brackets. The first time the app opens (or imports a backup) from before the change, it converts every stored bracket value once: deck estimates and their history, custom uncertainties, update targets and nudges, players' usual deck levels, feel-tap anchors, and unknown decks in a game in progress. The original data is kept on the device under deckledger.v1.preDec2026. Old value → new: up to 2.00 unchanged; 2.00–3.15 → B2; 3.15–3.67 → B3; 3.67–4.33 → B4; 4.33–6.00 → B5, straight lines in between. The boundaries come from where the owner placed his own decks (Anowon down towards 2; Yorvo and Kalamax up to 4; Vivi and Abdel up to 5). More → Brackets can show the old labels instead; that only converts what is shown.

The model now treats equal steps on the new scale as equal. Over 218 games, predicting each from the ones before it, the old scale did slightly better (8.6% better than chance against 7.5%), but the difference was not significant, and those estimates were all made thinking in old brackets.
