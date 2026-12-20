import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { metConditions } from '../engine/conditions';
import { explain, explainRanking, guideOf, PICK_LIMITS } from '../engine/explain';
import { gradePick, type Candidate, type PickResult, type Ranking } from '../engine/score';
import { ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type ChampId, type Draft, type Meta, type Role, type Side } from '../shared/types';
import { ChampImage } from './ChampImage';
import { Explain } from './Explain';
import { JungleDuel } from './JungleDuel';

const SHORT = 5;
const LONG = 20;
const SIDES: readonly Side[] = ['blue', 'red'];

const oneDecimal = (n: number): string =>
  n.toLocaleString('es', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function dataText(meta: Meta): string {
  const date = new Date(meta.generated);
  if (Number.isNaN(date.getTime())) return UI.patch(meta.patch);
  return UI.dataFrom(date.toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' }), meta.patch);
}

// El número no se separa del signo.
const winrateText = (winrate: number): string => UI.winrate(oneDecimal(winrate)).replace(' %', '\u00a0%');

function PoolVerdict({ result, meta, role }: { result: PickResult; meta: Meta; role: Role }) {
  const { reference, absoluteBest, poolUsed, pick } = result;
  const nameOf = (c: Candidate) => meta.champions[c.champ]!.name;
  if (!poolUsed) return <p className="pool-verdict">{UI.poolUnused(ROLE_NAMES[role])}</p>;
  if (reference.champ === absoluteBest.champ) return <p className="pool-verdict">{UI.poolWasBest(nameOf(reference))}</p>;
  return (
    <div className="pool-verdict">
      <dl>
        <dt>{UI.poolBest}</dt>
        <dd><strong>{nameOf(reference)}</strong></dd>
        <dt>{UI.absoluteBest}</dt>
        <dd><strong>{nameOf(absoluteBest)}</strong>, {UI.poolDiff(oneDecimal(absoluteBest.value - reference.value))}</dd>
      </dl>
      {pick && <p>{UI.poolGradeNote}</p>}
    </div>
  );
}

function Lineup({ side, draft, meta, champ }: { side: Side; draft: Draft; meta: Meta; champ: ChampId | null }) {
  return (
    <section className={`lineup lineup-${side}`}>
      <h3 id={`lineup-${side}`}>{UI.teams[side]}</h3>
      <ul aria-labelledby={`lineup-${side}`}>
        {ROLES.map((role) => {
          const mine = side === draft.playerSide && role === draft.playerRole;
          const shown = mine ? champ : draft[side][role];
          return (
            <li key={role} className={mine ? 'is-mine' : undefined}>
              <span className="lineup-portrait">{shown && <ChampImage meta={meta} champ={shown} />}</span>
              <span>{shown ? meta.champions[shown]!.name : UI.yourPick}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function Result({ headingRef, meta, draft, ranking, champ, pool, onAgain, onBack }: {
  headingRef: Ref<HTMLHeadingElement>;
  meta: Meta;
  draft: Draft;
  ranking: Ranking;
  champ: ChampId | null; // null: se acabó el tiempo
  pool: ChampId[] | null; // null: no se usa
  onAgain: () => void;
  onBack: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const firstNew = useRef<HTMLLIElement>(null);
  // "Ver más" desaparece al usarlo: el foco sigue en la primera fila nueva.
  useEffect(() => {
    if (expanded) firstNew.current?.focus({ preventScroll: true });
  }, [expanded]);

  const result = gradePick(ranking, champ, pool ?? []);
  const { grade, pick } = result;
  const candidates = ranking.bestIsFallback ? [ranking.best] : ranking.eligible;
  const explained = useMemo(() => {
    const met = metConditions(draft, meta);
    return {
      pick: pick && explain({ candidate: pick, guide: guideOf(pick.champ, meta), meta, met }, PICK_LIMITS),
      rows: explainRanking(candidates.slice(0, LONG), meta, met),
    };
  }, [draft, meta, ranking, champ]);

  return (
    <main className="result">
      <section className="verdict">
        <div className="score">
          <h1 ref={headingRef} tabIndex={-1} className="grade">
            <span className="visually-hidden">{UI.yourGrade} </span>
            {oneDecimal(grade)}
            <span className="grade-max"> / {oneDecimal(5)}</span>
          </h1>
          {pick ? (
            <div className="picked">
              <span className="picked-portrait"><ChampImage meta={meta} champ={pick.champ} /></span>
              <p>
                <span className="picked-role">{ROLE_NAMES[draft.playerRole]}</span>
                <span className="picked-name">{meta.champions[pick.champ]!.name}</span>
                {explained.pick!.winrate !== null && <span className="picked-winrate">{winrateText(explained.pick!.winrate)}</span>}
              </p>
            </div>
          ) : (
            <div className="timed-out">
              <p>{UI.timeUp}</p>
              <p>{UI.noPick}</p>
            </div>
          )}
        </div>
        {pool && <PoolVerdict result={result} meta={meta} role={draft.playerRole} />}
        {pick && <Explain explanation={explained.pick!} meta={meta} champ={pick.champ} grade={grade} />}
        {pick && <JungleDuel draft={draft} meta={meta} champ={pick.champ} />}
        <div className="actions">
          <button type="button" className="primary" onClick={onAgain}>{UI.again}</button>
          <button type="button" className="quiet" onClick={onBack}>{UI.backToSetup}</button>
        </div>
        {SIDES.map((side) => <Lineup key={side} side={side} draft={draft} meta={meta} champ={champ} />)}
      </section>

      <section className="ranking">
        <h2 id="ranking">{UI.ranking}</h2>
        <ol aria-labelledby="ranking">
          {candidates.slice(0, expanded ? LONG : SHORT).map((c, i) => {
            const mine = c.champ === champ;
            const explanation = explained.rows[i]!;
            return (
              <li
                key={c.champ}
                ref={i === SHORT ? firstNew : undefined}
                tabIndex={i === SHORT ? -1 : undefined}
                className={mine ? 'is-mine' : undefined}
              >
                <span className="rank-portrait"><ChampImage meta={meta} champ={c.champ} /></span>
                <div>
                  <p className="rank-name">
                    {meta.champions[c.champ]!.name}
                    {mine && <span className="rank-mine">{UI.yourPick}</span>}
                  </p>
                  {explanation.winrate !== null && <p className="rank-winrate">{winrateText(explanation.winrate)}</p>}
                </div>
                <span className="rank-grade">{oneDecimal(c.grade)}</span>
                <Explain explanation={explanation} meta={meta} champ={c.champ} />
              </li>
            );
          })}
        </ol>
        {!expanded && candidates.length > SHORT && (
          <button type="button" className="more" onClick={() => setExpanded(true)}>{UI.more}</button>
        )}
        <p className="data-date">{dataText(meta)}</p>
      </section>
    </main>
  );
}
