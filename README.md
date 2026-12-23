# Contrapick

A free last-pick trainer for League of Legends ranked solo/duo. You see a full draft (bans and nine picks), have 30 seconds to lock the tenth champion, and get a 0.0–5.0 grade for that pick, the best alternatives and a short explanation: lane matchup, matchups against the rest of the enemy team, synergies, damage profile and team composition.

The grade rates a draft decision inside the exercise. There are no player profiles, lookups or player rankings.

**Demo:** https://estebancolautti.github.io/contrapick/ (sample data, not real statistics). The interface is in Spanish.

![Setup](docs/screenshots/setup.jpg)
![Pick](docs/screenshots/pick.jpg)
![Result](docs/screenshots/result.jpg)

## Modes

- **Play:** a random draft for your role. Optionally ban one champion first, and grade against your own champion pool.
- **Custom:** build the bans and picks by hand, play them with or without the clock, and share the draft with a link.
- **My pool:** the champions you play in each role.

## How it works

- `pipeline/` collects games in GitHub Actions, daily once the real site is on. It uses two Riot API endpoints: league-v4, to find Emerald+ ranked solo/duo players, and match-v5, to read their finished queue 420 games. Each game is reduced to aggregated, anonymous counts, plus anonymous drafts (ten champions, the winner, lane leads at 10 minutes, and the length and final gold difference by role) for model training.
- `src/engine/` grades every candidate from those counts and hand-written champion traits. All of it is pure TypeScript, with no server or AI at runtime.
- `src/ui/` is a static React site that reads the published JSON.

### Data and privacy

- No summoner names, Riot IDs, PUUIDs or raw matches are stored or shown.
- Each collection deletes match ids older than 14 days, and counts and anonymous drafts older than 60 days. Before deleting them it adds them to fixed-size sums by champion traits (`pipeline/learn.ts`), which hold no games. They do not affect the grade.
- The grade uses the last 14 days.
- The Riot API key is an encrypted GitHub Actions secret. It never ships with the site, and the site never calls the Riot API.
- Champion art and ability icons come from Data Dragon.

## Run locally

```
npm install
npm run sample-data   # invented data in public/data/
npm run dev           # http://localhost:5173/contrapick/
npm run typecheck && npm test && npm run build
```

With real data, set `RIOT_API_KEY` and run `npm run pipeline -- --state state.json.gz --out public/data --budget-min 60`.

## Publishing

- `.github/workflows/demo.yml` publishes the demo with sample data to GitHub Pages.
- `.github/workflows/site.yml` collects games daily (or on demand with `gh workflow run site.yml`) and publishes the real site. It only does so when the `PUBLIC_SITE` variable is `true`, which needs a production key approved by Riot. The pipeline state lives in the `data-state` draft release.
- GitHub disables scheduled workflows after 60 days without repository activity. Re-enable it with `gh workflow enable site.yml`.

## Legal

Contrapick isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

Contrapick was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.
