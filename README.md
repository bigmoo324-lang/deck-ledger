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
After a game, the Result screen asks who won, who went first and how many mulligans each seat took (both optional). The app learns how much going first and taking two or more mulligans matter from the games that record them. Stats shows the learned effects; More > Luck and table size sets how they are used.

Mulligans have three modes. "Decks only" (default): a deck is not blamed for a bad opening hand, but each player's skill keeps their own mulligan habits; ratings are fitted in two stages (decks with mulligans allowed for, then players with those decks held fixed), and a known mulligan shifts the odds only by how far it differs from that player's usual rate. "Decks and players" forgives both. "Nothing" ignores mulligans.

In "Decks only", a deck is still held responsible for mulliganing more (or less) than its pilots usually do: each deck's 2+ mulligan rate is compared with its pilots' usual rates, shrunk heavily towards no difference (as if from 15 extra seats at exactly their rate), so a deck only carries this once it has plenty of recorded games. A player's general mulligan rate stays with the player.

On the Result screen your own seat also has "Close call: Keep / Ship" (Ship appears once you mulligan): tick them when a keep or a ship was a near thing. Stats > Close calls compares how those games went with your 6-card-or-fewer games, as odds against what the players and decks alone predict. If close keeps do better than going to six cards, keeping them is right. It needs roughly 30 of each before the ranges say much.

A "patch" file (it has `"deckLedgerPatch": 1` at the top) fills in who went first and mulligans on games you already have, matched by game and player. Import it like a backup. It only fills blanks: a game where you have recorded either yourself keeps your values, and nothing else changes, so importing it again is harmless.

## Table size
In 4- and 5-player pods the gaps between seats count for less than in 3-player pods (3-player is the reference). The app learns by how much in the background (`worker.js`): it predicts each big-pod game from all the others and finds the factor that makes those predictions honest, starting from "no difference". It re-learns after every five new 4-player or three new 5+-player games. 6+-player pods share the 5-player factor. Stats shows the learned values; More > Luck and table size switches it off.

## Estimates and hindsight
Each estimate records when it was set (estimates made before this feature are stamped the first time the new version opens). Editing the estimate of a deck you have played against asks first: results are already in its rating, so only change it for something new you have learned, such as the list. Stats > Fresh test of your estimates scores your estimates on games logged after they were set, which no hindsight can touch.

## Which deck should I bring?
On the Log a game screen, once you and at least one opponent are seated, "Which of my decks fits this table?" ranks your decks: by win chance (decks and players), or by deck power only (rating gap to the table's average deck, ignoring who is playing). Unknown opponent decks use the player's usual level, else the average of their decks. Tap a deck to put it in your seat.

## Backups
Your data lives only in this browser. More > Export backup opens the share sheet (or downloads the file): save it to iCloud Drive, Google Drive or an email to yourself. After five or more games and two weeks without a backup, the Decks screen shows a reminder (dismiss it for a week with the cross).

## Commanders and art
`commanders.json` lists every card that can be a commander (from Scryfall: name, card id, colour identity). Typing a commander or an opponent's deck name suggests matches, and each deck stores its commander's card id to show its art, which loads from Scryfall's image servers when online. Existing decks are matched automatically. More > Commander art hides it. Deck Ledger is unofficial Fan Content permitted under the Fan Content Policy. Not approved/endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC.

To refresh the list (new sets), fetch `https://api.scryfall.com/cards/search?q=is:commander&unique=cards&order=name` page by page and save `[name, id without dashes, colour identity]` for each card.

## Updating
Upload the new files over the old ones. The service worker (`sw.js`) keeps the app working offline; its cache name changes with each release so phones pick up the new version the next time the app is opened online.
