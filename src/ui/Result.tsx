import { useEffect, useMemo, useRef, useState, type Ref } from 'react';
import { buildTip } from '../engine/build';
import { metConditions } from '../engine/conditions';
import { explain, explainRanking, guideOf, joinNames, pickLimits, type Explanation } from '../engine/explain';
import { gapText } from '../engine/reasons';
import { filled, gradePick, type Candidate, type PickResult, type Ranking } from '../engine/score';
import { ROLE_NAMES, UI } from '../i18n/es';
import { ROLES, type ChampId, type Draft, type Meta, type Role, type Side } from '../shared/types';
import { ChampArt, ChampImage } from './ChampImage';
import { Explain } from './Explain';
import { GamePlanView } from './GamePlanView';
import { JungleDuel } from './JungleDuel';

const SHORT = 5;
const COUNT_MS = 700;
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
const strengthText = (winrate: number): string =>
  `${UI.strength(winrate)}: ${UI.winrate(oneDecimal(winrate))}`.replace(' %', '\u00a0%');

function buildText(champ: ChampId, { playerRole, playerSide, ...teams }: Draft, meta: Meta): string | null {
  const tip = buildTip(champ, playerRole, filled(teams[playerSide === 'blue' ? 'red' : 'blue']), meta);
  if (!tip) return null;
  const who = joinNames(tip.who.map((c) => meta.champions[c]!.name));
  return UI.build(who, meta.items![tip.item]!.name, Math.round(tip.rate * 100)).replace(' %', '\u00a0%');
}

// Cuenta hasta la nota una sola vez; sin animación si el sistema pide menos movimiento.
function useCountUp(target: number): number {
  const [value, setValue] = useState(target);
  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || typeof requestAnimationFrame !== 'function') return;
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / COUNT_MS);
      setValue(target * (1 - (1 - t) ** 3));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

/** Cinco segmentos, como cinco slots: cada uno es un punto de nota. */
function GradeMeter({ grade }: { grade: number }) {
  return (
    <span className="meter" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className="meter-seg">
          <span style={{ transform: `scaleX(${Math.max(0, Math.min(1, grade - i))})`, transitionDelay: `${i * 90}ms` }} />
        </span>
      ))}
    </span>
  );
}

const tier = (grade: number): string => (grade >= 3.5 ? 'high' : grade >= 2 ? 'mid' : 'low');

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

/** El draft entero, siempre a la vista mientras se lee la explicación. */
function DraftStrip({ draft, meta, champ }: { draft: Draft; meta: Meta; champ: ChampId | null }) {
  return (
    <nav className="draft-strip" aria-label={UI.lineupsTitle}>
      {SIDES.map((side) => (
        <ul key={side} className={`strip-team strip-${side}`} aria-label={UI.teams[side]}>
          {ROLES.map((role) => {
            const mine = side === draft.playerSide && role === draft.playerRole;
            const shown = mine ? champ : draft[side][role];
            const label = `${ROLE_NAMES[role]}: ${shown ? meta.champions[shown]!.name : UI.noPick}`;
            return (
              <li key={role} className={mine ? 'is-mine' : undefined} title={label} aria-label={label}>
                {shown && <ChampImage meta={meta} champ={shown} />}
              </li>
            );
          })}
        </ul>
      ))}
    </nav>
  );
}

/** Un campeón explicado; con título propio cuando va junto a otro. */
function Side({ label, meta, candidate, explanation, build, grade, limit }: {
  label: string; meta: Meta; candidate: Candidate; explanation: Explanation; build: string | null; grade: number; limit?: number;
}) {
  return (
    <article className="side">
      <header>
        <ChampImage meta={meta} champ={candidate.champ} />
        <h3><span>{label}</span> {meta.champions[candidate.champ]!.name}</h3>
        <strong>{oneDecimal(grade)}</strong>
      </header>
      <Explain explanation={explanation} meta={meta} champ={candidate.champ} grade={limit ?? grade} />
      {build && <dl className="reasons"><dt>{UI.buildLabel}</dt><dd>{build}</dd></dl>}
    </article>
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
  const { grade, pick, reference } = result;
  const other = pick?.champ === reference.champ ? null : reference; // el mejor, si no lo fijaste
  const candidates = ranking.bestIsFallback ? [ranking.best] : ranking.eligible;
  const explained = useMemo(() => {
    const met = metConditions(draft, meta);
    const enemies = draft[draft.playerSide === 'blue' ? 'red' : 'blue'];
    const full = (c: Candidate, g: number) => explain(
      { candidate: c, guide: guideOf(c.champ, meta), meta, met, role: draft.playerRole, enemies, allies: draft[draft.playerSide] }, pickLimits(g),
    );
    return {
      pick: pick && full(pick, grade),
      best: other && full(other, 5),
      gap: gapText(result, meta, joinNames),
      build: pick && buildText(pick.champ, draft, meta),
      bestBuild: other && buildText(other.champ, draft, meta),
      rows: explainRanking(candidates.slice(0, LONG), meta, met, guideOf, draft.playerRole),
    };
  }, [draft, meta, ranking, champ, pool]);

  const shownGrade = useCountUp(grade);
  const [meterOn, setMeterOn] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setMeterOn(true), 60);
    return () => clearTimeout(id);
  }, []);

  return (
    <>
      <DraftStrip draft={draft} meta={meta} champ={champ} />
      <main className={`result tier-${tier(grade)}`}>
        <section className="result-hero">
          {pick && <ChampArt meta={meta} champ={pick.champ} className="hero-art" />}
          <div className="hero-score">
            <h1 ref={headingRef} tabIndex={-1} className="grade">
              <span className="visually-hidden">{UI.yourGrade} {oneDecimal(grade)} {UI.outOf}</span>
              <span aria-hidden="true">{oneDecimal(shownGrade)}</span>
              <span className="grade-max" aria-hidden="true">{UI.outOf}</span>
            </h1>
            <GradeMeter grade={meterOn ? grade : 0} />
            <p className="verdict-word">{pick ? UI.verdict(grade) : UI.timeUp}</p>
            {pick && ranking.best.grade < 5 && (
              <p className="tie">{pick.champ === ranking.best.champ ? UI.bestAvailable : UI.noPerfect(oneDecimal(ranking.best.grade))}</p>
            )}
            {result.tie && <p className="tie">{UI.tie(meta.champions[result.reference.champ]!.name)}</p>}
          </div>
          <div className="hero-pick">
            {pick ? (
              <div className="picked">
                <span className="picked-portrait"><ChampImage meta={meta} champ={pick.champ} /></span>
                <p>
                  <span className="picked-role">{ROLE_NAMES[draft.playerRole]}</span>
                  <span className="picked-name">{meta.champions[pick.champ]!.name}</span>
                  {explained.pick!.winrate !== null && <span className="picked-winrate">{strengthText(explained.pick!.winrate)}</span>}
                </p>
              </div>
            ) : (
              <div className="timed-out">
                <p>{UI.noPick}</p>
              </div>
            )}
            <div className="actions">
              <button type="button" className="primary" onClick={onAgain}>{UI.again}</button>
              <button type="button" className="quiet" onClick={onBack}>{UI.backToSetup}</button>
            </div>
          </div>
        </section>

        <section className="verdict" aria-labelledby="why">
          <h2 id="why">{pick ? UI.whyTitle : UI.bestTitle}</h2>
          {pool && <PoolVerdict result={result} meta={meta} role={draft.playerRole} />}
          {explained.gap && <p>{explained.gap}</p>}
          {other ? (
            <div className="sides">
              {pick && <Side label={UI.yourPick} meta={meta} candidate={pick} explanation={explained.pick!} build={explained.build} grade={grade} />}
              <Side label={result.poolUsed ? UI.bestInPool : UI.bestPick} meta={meta} candidate={other} explanation={explained.best!} build={explained.bestBuild} grade={other.grade} limit={5} />
            </div>
          ) : (
            <>
              <Explain explanation={explained.pick!} meta={meta} champ={pick!.champ} grade={grade} />
              {explained.build && <dl className="reasons"><dt>{UI.buildLabel}</dt><dd>{explained.build}</dd></dl>}
            </>
          )}
          {pick && <GamePlanView draft={draft} meta={meta} champ={pick.champ} lane={pick.factors.find((f) => f.kind === 'lane')?.raw} />}
          {pick && <JungleDuel draft={draft} meta={meta} champ={pick.champ} />}
        </section>

        <section className="ranking">
          <h2 id="ranking">{UI.ranking}</h2>
          <p className="strength-note">{UI.strengthNote}</p>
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
                    {explanation.winrate !== null && <p className="rank-winrate">{strengthText(explanation.winrate)}</p>}
                  </div>
                  <span className="rank-grade">
                    {oneDecimal(c.grade)}
                    <span className="rank-bar" aria-hidden="true"><span style={{ transform: `scaleX(${c.grade / 5})` }} /></span>
                  </span>
                  <details className="rank-why">
                    <summary>{UI.rankWhy}<span className="visually-hidden"> {meta.champions[c.champ]!.name}</span></summary>
                    <Explain explanation={explanation} meta={meta} champ={c.champ} />
                  </details>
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
    </>
  );
}
