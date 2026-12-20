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

## Aviso legal

Contrapick isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

Contrapick was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.
