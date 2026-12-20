# Contrapick

Ejercicio de last pick para League of Legends. Draft con bans y 9 picks, 30 s para fijar un campeón y una nota de 0.0 a 5.0 con explicación.

## Uso

```
npm install
npm run sample-data
npm run dev
npm test
```

`sample-data` genera datos de muestra en `public/data/`. Con datos reales: `npm run pipeline -- --state state.json.gz --out public/data --budget-min 60`, con la clave de Riot en la variable de entorno `RIOT_API_KEY`.

## Publicación

`.github/workflows/site.yml` recolecta partidas cada día a las 09:17 UTC, o a mano con `gh workflow run site.yml`, y publica el sitio en GitHub Pages. El estado se guarda en el release borrador `data-state`.

- Secreto `RIOT_API_KEY`: clave de la Riot API.
- Variable `PUBLIC_SITE`: el cron y el sitio solo se activan si vale `true`. Requiere una clave de producción aprobada por Riot.
- GitHub desactiva el cron tras 60 días sin actividad en el repo. Se reactiva con `gh workflow enable site.yml`.

## Aviso legal

Contrapick isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

Contrapick was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.
