import { BOLIRANAS, planFrom, splitSizes, effectiveQ, roundNames, cumpleEtapas } from '../public/shared/plan.js';

export class TorneoError extends Error {
  constructor(message, code = 'INVALIDO') { super(message); this.code = code; }
}
const fail = (m, c) => { throw new TorneoError(m, c); };

const shuffle = (a) => {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

export function createTorneo(db) {
  const cache = new Map();
  const st = (sql) => cache.get(sql) ?? cache.set(sql, db.prepare(sql)).get(sql);
  const all = (sql, ...p) => st(sql).all(...p);
  const get = (sql, ...p) => st(sql).get(...p);
  const run = (sql, ...p) => st(sql).run(...p);

  const newTournament = (name) => run('INSERT INTO tournaments (name, created_at) VALUES (?,?)', name, new Date().toLocaleString('sv-SE', { timeZone: 'America/Bogota' }));
  if (!get('SELECT id FROM tournaments LIMIT 1')) newTournament('Torneo de Bolirana');

  const T = () => get('SELECT * FROM tournaments ORDER BY id DESC LIMIT 1');
  const slotsOf = (mid) => all('SELECT * FROM match_slots WHERE match_id=? ORDER BY pos, id', mid);
  const roundAt = (idx) => get('SELECT * FROM rounds WHERE tournament_id=? AND idx=?', T().id, idx);
  const mainMatches = (rid) => all("SELECT * FROM matches WHERE round_id=? AND kind<>'tercero' ORDER BY pos, id", rid);
  const sizeOf = (mid) => get('SELECT COUNT(*) c FROM match_slots WHERE match_id=?', mid).c;

  // Las referencias se limitan siempre al torneo vigente: los anteriores son historial.
  const matchById = (id) =>
    get('SELECT m.*, r.idx FROM matches m JOIN rounds r ON r.id=m.round_id WHERE m.id=? AND r.tournament_id=?', int(id), T().id)
    ?? fail('Ese encuentro ya no existe.');
  const roundById = (id) => get('SELECT * FROM rounds WHERE id=? AND tournament_id=?', int(id), T().id) ?? fail('Esa ronda ya no existe.');
  const slotById = (id) => get('SELECT * FROM match_slots WHERE id=?', int(id)) ?? fail('Ese puesto ya no existe.');
  const playerById = (id) => get('SELECT * FROM participants WHERE id=? AND tournament_id=?', int(id), T().id) ?? fail('Ese participante no existe.');

  function int(v, min = 0, max = Number.MAX_SAFE_INTEGER) {
    if (!Number.isInteger(v) || v < min || v > max) fail('Valor no válido.');
    return v;
  }
  function text(v, label, max = 40) {
    const s = String(v ?? '').trim().replace(/\s+/g, ' ');
    if (!s) fail(`Escribe ${label}.`);
    if (s.length > max) fail(`${label} es demasiado largo (máximo ${max} letras).`);
    return s;
  }
  function config(g, q) {
    int(g, 0, 20); int(q, 0, 10);
    if (g === 1) fail('Deben competir al menos 2 jugadores por bolirana.');
    if (g && q >= g) fail('Los clasificados deben ser menos que los jugadores por bolirana.');
  }
  const pendiente = (m) => { if (m.status === 'terminado') fail('Ese encuentro ya tiene resultado. Deshaz el resultado para modificarlo.'); };

  // ---------- Estructura ----------

  function addSlot(mid, c) {
    const pos = get('SELECT COALESCE(MAX(pos),0)+1 p FROM match_slots WHERE match_id=?', mid).p;
    run('INSERT INTO match_slots (match_id,pos,participant_id,src_match_id,src_kind,src_rank) VALUES (?,?,?,?,?,?)',
      mid, pos, c.participant_id ?? null, c.src_match_id ?? null, c.src_kind ?? null, c.src_rank ?? null);
  }
  function addMatch(rid, pos, kind, q, lane, turn) {
    return Number(run('INSERT INTO matches (round_id,pos,kind,lane,turn,q_target) VALUES (?,?,?,?,?,?)', rid, pos, kind, lane, turn, q).lastInsertRowid);
  }
  function deleteRoundsFrom(idx) {
    const tid = T().id;
    if (get("SELECT 1 FROM matches m JOIN rounds r ON r.id=m.round_id WHERE r.tournament_id=? AND r.idx>=? AND m.status='terminado'", tid, idx))
      fail('Este cambio modifica rondas que ya tienen resultados. Deshaz primero esos resultados.');
    // De la última hacia atrás
    for (const r of all('SELECT id FROM rounds WHERE tournament_id=? AND idx>=? ORDER BY idx DESC', tid, idx)) run('DELETE FROM rounds WHERE id=?', r.id);
  }
  /** Crea una ronda. g y q en 0 = automático según cuántos jugadores haya. */
  function createRound(idx, contents, g, q) {
    const plan = planFrom(contents.length, idx, g, q)[0];
    const sizes = splitSizes(contents.length, plan.m);
    const rid = Number(run('INSERT INTO rounds (tournament_id,idx,group_size,qualify) VALUES (?,?,?,?)', T().id, idx, g, q).lastInsertRowid);
    // Si las boliranas anteriores se juntan exactas (1 con 2, 3 con 4…) van seguidas;
    // si no, se reparten para que no se repita el mismo grupo.
    const previas = new Set(contents.map((c) => c.src_match_id)).size;
    const seguidas = idx === 0 || previas % plan.m === 0;
    const grupos = sizes.map(() => []);
    if (seguidas) { let k = 0; sizes.forEach((size, i) => { for (let j = 0; j < size; j++) grupos[i].push(contents[k++]); }); }
    else contents.forEach((c, k) => grupos[k % plan.m].push(c));
    grupos.forEach((grupo, i) => {
      const mid = addMatch(rid, i + 1, plan.m === 1 ? 'final' : 'normal', plan.q || 1, (i % BOLIRANAS) + 1, Math.floor(i / BOLIRANAS) + 1);
      grupo.forEach((c) => addSlot(mid, c));
    });
  }
  function exigirEtapas() {
    const t = T(), n = get('SELECT COUNT(*) c FROM participants WHERE tournament_id=?', t.id).c;
    const rondas = all('SELECT id FROM rounds WHERE tournament_id=? ORDER BY idx', t.id);
    const finalistas = mainMatches(rondas.at(-1).id).reduce((s, m) => s + sizeOf(m.id), 0);
    if (!cumpleEtapas(n, rondas.length, finalistas)) fail('Con esa configuración no quedan 4 en la final. Cambia cuántos pasan o déjalo en automático.');
  }
  /** Puestos que esta ronda entrega a la siguiente: C = clasificados, P = perdedores. */
  function feeders(rid, kind) {
    const out = [];
    for (const m of mainMatches(rid)) {
      const n = kind === 'C' ? m.qualifiers : sizeOf(m.id) - m.qualifiers;
      for (let r = 1; r <= n; r++) out.push({ src_match_id: m.id, src_kind: kind, src_rank: r });
    }
    return out;
  }
  const key = (s) => `${s.src_match_id}${s.src_kind}${s.src_rank}`;
  const sameSet = (a, b) => a.length === b.length && a.map(key).sort().join() === b.map(key).sort().join();

  /** Encuentro por el tercer puesto: sólo si la final es de 2 jugadores. */
  function syncThird(round) {
    const fin = mainMatches(round.id).find((m) => m.kind === 'final');
    const third = get("SELECT * FROM matches WHERE round_id=? AND kind='tercero'", round.id);
    const want = fin && sizeOf(fin.id) === 2 && round.idx > 0 ? feeders(roundAt(round.idx - 1).id, 'P') : [];
    if (third && sameSet(slotsOf(third.id), want)) return;
    if (third) {
      if (third.status === 'terminado') fail('El tercer puesto ya tiene resultado. Deshazlo primero.');
      run('DELETE FROM matches WHERE id=?', third.id);
    }
    if (want.length) {
      const mid = addMatch(round.id, 999, 'tercero', 1, 2, 1);
      want.forEach((c) => addSlot(mid, c));
    }
  }

  /** Ajusta clasificados y recalcula las rondas siguientes si la ronda idx cambió. */
  function sync(idx) {
    const round = roundAt(idx);
    if (!round) return;
    const matches = mainMatches(round.id).map((m) => ({ ...m, size: sizeOf(m.id) }));
    const isFinal = matches.filter((m) => m.size).length <= 1;
    if (!isFinal && matches.every((m) => m.size <= 1)) fail('Cada jugador quedaría solo en su bolirana. Deja al menos 2 en una.');
    for (const m of matches) {
      const kind = isFinal && m.size ? 'final' : 'normal';
      const q = kind === 'final' ? Math.min(3, m.size) : effectiveQ(m.size, m.q_target);
      if (m.kind !== kind || m.qualifiers !== q) {
        if (m.status === 'terminado') fail('Este cambio altera un encuentro que ya tiene resultado. Deshazlo primero.');
        run('UPDATE matches SET kind=?, qualifiers=? WHERE id=?', kind, q, m.id);
      }
    }
    syncThird(round);
    if (isFinal) return deleteRoundsFrom(idx + 1);

    const want = feeders(round.id, 'C');
    const next = roundAt(idx + 1);
    const have = next ? mainMatches(next.id).flatMap((m) => slotsOf(m.id)) : [];
    if (!next || !sameSet(have, want)) {
      deleteRoundsFrom(idx + 1);
      createRound(idx + 1, want, 0, 0);
    }
    sync(idx + 1);
  }

  /** Lleva a cada puesto el participante que le corresponde según los resultados. */
  function fill() {
    const src = all(`SELECT s.id, s.src_match_id mid, s.src_kind k, s.src_rank r FROM match_slots s
      JOIN matches m ON m.id=s.match_id JOIN rounds r ON r.id=m.round_id
      WHERE r.tournament_id=? AND s.src_match_id IS NOT NULL ORDER BY r.idx`, T().id);
    for (const s of src) {
      const from = get('SELECT status FROM matches WHERE id=?', s.mid);
      let pid = null;
      if (from.status === 'terminado') {
        const list = slotsOf(s.mid).filter((x) => x.result === (s.k === 'C' ? 'C' : 'E'));
        if (s.k === 'C') list.sort((a, b) => a.place - b.place);
        pid = list[s.r - 1]?.participant_id ?? null;
      }
      run('UPDATE match_slots SET participant_id=? WHERE id=?', pid, s.id);
    }
  }

  function refresh() {
    const t = T();
    const rounds = all('SELECT * FROM rounds WHERE tournament_id=? ORDER BY idx', t.id);
    const names = roundNames(rounds.length);
    rounds.forEach((r, i) => run('UPDATE rounds SET name=? WHERE id=?', names[i], r.id));

    let finished = false;
    if (rounds.length) {
      const last = all('SELECT * FROM matches WHERE round_id=?', rounds.at(-1).id).filter((m) => sizeOf(m.id));
      finished = last.length > 0 && last.every((m) => m.status === 'terminado');
      run('UPDATE tournaments SET status=? WHERE id=?', finished ? 'finalizado' : 'en_curso', t.id);
    }
    const rows = all(`SELECT s.participant_id pid, s.result, s.place, m.kind, m.status, r.idx FROM match_slots s
      JOIN matches m ON m.id=s.match_id JOIN rounds r ON r.id=m.round_id
      WHERE r.tournament_id=? AND s.participant_id IS NOT NULL ORDER BY r.idx`, t.id);
    const latest = new Map(rows.map((r) => [r.pid, r]));
    for (const p of all('SELECT * FROM participants WHERE tournament_id=?', t.id)) {
      const l = latest.get(p.id);
      let status = 'inscrito', pos = null;
      if (l) {
        if (l.status !== 'terminado') status = l.kind === 'final' && l.idx > 0 ? 'finalista' : l.idx > 0 && l.kind !== 'tercero' ? 'clasificado' : 'compitiendo';
        else if (l.kind === 'normal') status = l.result === 'C' ? 'clasificado' : 'eliminado';
        else {
          pos = l.kind === 'final' ? l.place : l.place === 1 ? 3 : null;
          status = { 1: 'campeon', 2: 'segundo', 3: 'tercero' }[pos] ?? 'eliminado';
        }
      }
      if (p.status !== status || p.final_position !== pos) run('UPDATE participants SET status=?, final_position=? WHERE id=?', status, pos, p.id);
    }
  }

  // ---------- Resultados ----------

  function resetResult(m, cascade) {
    if (m.status !== 'terminado') return;
    const later = all("SELECT DISTINCT m.* FROM matches m JOIN match_slots s ON s.match_id=m.id WHERE s.src_match_id=? AND m.status='terminado'", m.id);
    if (later.length && !cascade) fail('Los jugadores de este encuentro ya jugaron la ronda siguiente. Si continúas, también se borrarán esos resultados posteriores.', 'CASCADA');
    later.forEach((x) => resetResult(x, true));
    run('UPDATE match_slots SET result=NULL, place=NULL WHERE match_id=?', m.id);
    run("UPDATE matches SET status='pendiente' WHERE id=?", m.id);
  }

  const activo = () => { const t = T(); if (t.status === 'inscripcion') fail('Primero organiza el torneo.'); return t; };
  const ready = (mid) => { const s = slotsOf(mid); return s.length > 0 && s.every((x) => x.participant_id); };
  const actions = {
    'participante.agregar'({ nombre, apellido }) {
      const t = T();
      const n = text(nombre, 'el nombre'), a = text(apellido, 'el apellido');
      if (t.status === 'finalizado') fail('El torneo ya terminó. Crea un torneo nuevo para inscribir.');
      let target = null;
      if (t.status === 'en_curso') {
        target = mainMatches(roundAt(0).id).filter((m) => m.status === 'pendiente').map((m) => ({ ...m, size: sizeOf(m.id) })).sort((x, y) => x.size - y.size || x.pos - y.pos)[0]
          ?? fail('La primera ronda ya se jugó: no se pueden inscribir más participantes.');
      }
      // Sigue al número más alto; si se borraron todos, vuelve a empezar en 1
      const numero = get('SELECT COALESCE(MAX(number),0)+1 n FROM participants WHERE tournament_id=?', t.id).n;
      const id = Number(run('INSERT INTO participants (tournament_id,number,first_name,last_name) VALUES (?,?,?,?)', t.id, numero, n, a).lastInsertRowid);
      if (target) { addSlot(target.id, { participant_id: id }); sync(0); }
    },
    'participante.editar'({ id, nombre, apellido }) {
      run('UPDATE participants SET first_name=?, last_name=? WHERE id=?', text(nombre, 'el nombre'), text(apellido, 'el apellido'), playerById(id).id);
    },
    'participante.eliminar'({ id }) {
      const p = playerById(id);
      const slots = all('SELECT s.id, m.status, r.idx FROM match_slots s JOIN matches m ON m.id=s.match_id JOIN rounds r ON r.id=m.round_id WHERE s.participant_id=?', p.id);
      if (slots.some((s) => s.status === 'terminado' || s.idx > 0)) fail('Este participante ya jugó. Si se retira, márcalo como eliminado en su encuentro.');
      if (slots.length && get('SELECT COUNT(*) c FROM participants WHERE tournament_id=?', T().id).c <= 2) fail('El torneo necesita al menos 2 participantes.');
      slots.forEach((s) => run('DELETE FROM match_slots WHERE id=?', s.id));
      run('DELETE FROM participants WHERE id=?', p.id);
      if (slots.length) sync(0);
    },

    'torneo.organizar'({ g, q }) {
      const t = T();
      if (t.status !== 'inscripcion') fail('El torneo ya está organizado.');
      config(g, q);
      const ps = all('SELECT id participant_id FROM participants WHERE tournament_id=?', t.id);
      if (ps.length < 2) fail('Inscribe al menos 2 participantes.');
      run('UPDATE tournaments SET group_size=?, qualify=? WHERE id=?', g, q, t.id);
      createRound(0, shuffle(ps), g, q);
      sync(0);
      exigirEtapas();
    },
    'torneo.reabrir'({ forzar }) {
      const t = activo();
      const played = get("SELECT 1 FROM matches m JOIN rounds r ON r.id=m.round_id WHERE r.tournament_id=? AND m.status='terminado'", t.id);
      if (played && !forzar) fail('El torneo ya tiene resultados y se borrarán.', 'CASCADA');
      for (const r of all('SELECT id FROM rounds WHERE tournament_id=? ORDER BY idx DESC', t.id)) run('DELETE FROM rounds WHERE id=?', r.id);
      run("UPDATE tournaments SET status='inscripcion' WHERE id=?", t.id);
    },
    'torneo.renombrar'({ nombre }) { run('UPDATE tournaments SET name=? WHERE id=?', text(nombre, 'el nombre del torneo', 60), T().id); },
    'torneo.nuevo'({ nombre }) { newTournament(text(nombre, 'el nombre del torneo', 60)); },
    'ronda.reorganizar'({ ronda, g, q, sortear }) {
      const r = roundById(ronda);
      config(g, q);
      let contents = r.idx === 0
        ? mainMatches(r.id).flatMap((m) => slotsOf(m.id)).map((s) => ({ participant_id: s.participant_id }))
        : feeders(roundAt(r.idx - 1).id, 'C');
      if (sortear) contents = shuffle(contents);
      deleteRoundsFrom(r.idx);
      createRound(r.idx, contents, g, q);
      sync(r.idx);
      exigirEtapas();
    },
    'encuentro.agregar'({ ronda }) {
      const r = roundById(ronda);
      const ms = mainMatches(r.id);
      if (ms.some((m) => !sizeOf(m.id))) fail('Ya hay un encuentro vacío en esta ronda. Mueve jugadores hacia él.');
      const i = ms.length;
      addMatch(r.id, Math.max(0, ...ms.map((m) => m.pos)) + 1, 'normal', r.qualify || 2, (i % BOLIRANAS) + 1, Math.floor(i / BOLIRANAS) + 1);
      sync(r.idx);
    },
    'encuentro.quitar'({ id }) {
      const m = matchById(id);
      if (sizeOf(m.id)) fail('Primero mueve sus jugadores a otro encuentro.');
      run('DELETE FROM matches WHERE id=?', m.id);
      sync(m.idx);
    },
    'encuentro.configurar'({ id, bolirana, tanda, q }) {
      const m = matchById(id);
      pendiente(m);
      if (bolirana !== undefined) {
        int(bolirana, 1, BOLIRANAS);
        run('UPDATE matches SET lane=? WHERE id=?', bolirana, m.id);
      }
      if (tanda !== undefined) run('UPDATE matches SET turn=? WHERE id=?', int(tanda, 1, 99), m.id);
      if (q !== undefined) {
        if (m.kind !== 'normal') fail('En este encuentro se definen puestos, no clasificados.');
        if (int(q, 1, 20) >= sizeOf(m.id)) fail('Deben clasificar menos jugadores de los que compiten.');
        run('UPDATE matches SET q_target=? WHERE id=?', q, m.id);
        sync(m.idx);
      }
    },
    'encuentro.resultado'({ id, clasificados, cascada }) {
      const m = matchById(id);
      const slots = slotsOf(m.id);
      if (!ready(m.id)) fail('Todavía faltan jugadores por definir en este encuentro.');
      if (!Array.isArray(clasificados) || new Set(clasificados).size !== clasificados.length || !clasificados.every((p) => slots.some((s) => s.participant_id === p)))
        fail('Selección no válida.');
      if (clasificados.length !== m.qualifiers) fail(`Debes seleccionar exactamente ${m.qualifiers}.`);
      resetResult(m, cascada);
      for (const s of slots) {
        const i = clasificados.indexOf(s.participant_id);
        run('UPDATE match_slots SET result=?, place=? WHERE id=?', i >= 0 ? 'C' : 'E', i >= 0 ? i + 1 : null, s.id);
      }
      run("UPDATE matches SET status='terminado' WHERE id=?", m.id);
    },
    'encuentro.deshacer'({ id, cascada }) { resetResult(matchById(id), cascada); },

    'puesto.intercambiar'({ a, b }) {
      const [x, y] = [slotById(a), slotById(b)];
      const [mx, my] = [matchById(x.match_id), matchById(y.match_id)];
      if (mx.round_id !== my.round_id || (mx.kind === 'tercero') !== (my.kind === 'tercero')) fail('Sólo se pueden intercambiar jugadores de la misma ronda.');
      pendiente(mx); pendiente(my);
      const set = 'UPDATE match_slots SET participant_id=?, src_match_id=?, src_kind=?, src_rank=? WHERE id=?';
      run(set, y.participant_id, y.src_match_id, y.src_kind, y.src_rank, x.id);
      run(set, x.participant_id, x.src_match_id, x.src_kind, x.src_rank, y.id);
    },
    'puesto.mover'({ puesto, encuentro }) {
      const s = slotById(puesto);
      const [from, to] = [matchById(s.match_id), matchById(encuentro)];
      if (from.id === to.id) return;
      if (from.round_id !== to.round_id || from.kind === 'tercero' || to.kind === 'tercero') fail('Sólo se puede mover dentro de la misma ronda.');
      pendiente(from); pendiente(to);
      run('DELETE FROM match_slots WHERE id=?', s.id);
      addSlot(to.id, s);
      sync(from.idx);
    },
  };

  /** Ajustes internos (clave del celular). */
  const ajuste = (k, crear) => {
    const v = get('SELECT valor FROM ajustes WHERE clave=?', k)?.valor;
    if (v) return v;
    const nuevo = crear();
    run('INSERT INTO ajustes VALUES (?,?)', k, nuevo);
    return nuevo;
  };

  function act(type, data = {}) {
    if (!Object.hasOwn(actions, type)) fail('Acción desconocida.');
    db.exec('BEGIN IMMEDIATE');
    try {
      actions[type](data);
      fill();
      refresh();
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }

  function state() {
    const t = T();
    return {
      torneo: { id: t.id, nombre: t.name, estado: t.status, g: t.group_size, q: t.qualify },
      participantes: all('SELECT id, number numero, first_name nombre, last_name apellido, status estado, final_position posicion FROM participants WHERE tournament_id=? ORDER BY number', t.id),
      rondas: all('SELECT * FROM rounds WHERE tournament_id=? ORDER BY idx', t.id).map((r) => ({
        id: r.id, idx: r.idx, nombre: r.name, g: r.group_size, q: r.qualify,
        encuentros: all('SELECT * FROM matches WHERE round_id=? ORDER BY pos, id', r.id).map((m) => ({
          id: m.id, pos: m.pos, tipo: m.kind, bolirana: m.lane, tanda: m.turn, q: m.qualifiers, estado: m.status,
          puestos: slotsOf(m.id).map((s) => ({ id: s.id, pid: s.participant_id, src: s.src_match_id, srcTipo: s.src_kind, srcRank: s.src_rank, resultado: s.result, lugar: s.place })),
        })),
      })),
    };
  }

  const historial = () => all('SELECT id, name nombre, status estado, created_at fecha FROM tournaments ORDER BY id DESC').map((t) => ({
    ...t,
    inscritos: get('SELECT COUNT(*) c FROM participants WHERE tournament_id=?', t.id).c,
    podio: all("SELECT final_position posicion, first_name || ' ' || last_name nombre FROM participants WHERE tournament_id=? AND final_position IS NOT NULL ORDER BY final_position", t.id),
  }));

  // ---------- Copia en la nube ----------
  const TABLAS = {
    tournaments: 'id=?', participants: 'tournament_id=?', rounds: 'tournament_id=?',
    matches: 'round_id IN (SELECT id FROM rounds WHERE tournament_id=?)',
    match_slots: 'match_id IN (SELECT m.id FROM matches m JOIN rounds r ON r.id=m.round_id WHERE r.tournament_id=?)',
  };
  const ids = () => all('SELECT id FROM tournaments ORDER BY id').map((t) => t.id);
  const vacio = () => ids().length === 1 && T().status === 'inscripcion' && !get('SELECT 1 FROM participants');
  function copia(id) {
    const equipo = ajuste('equipo', () => crypto.randomUUID());
    const respaldo = Object.fromEntries(Object.entries(TABLAS).map(([t, w]) => [t, all(`SELECT * FROM ${t} WHERE ${w} ORDER BY id`, id)]));
    const t = respaldo.tournaments[0];
    return {
      id: `${equipo}-${id}`, equipo, nombre: t.name, estado: t.status, creado: t.created_at, respaldo,
      participantes: respaldo.participants.map((p) => ({ numero: p.number, nombre: p.first_name, apellido: p.last_name, estado: p.status, puesto: p.final_position })),
    };
  }
  /** Sólo sobre una base vacía. */
  function restaurar(copias) {
    if (!vacio()) fail('Este computador ya tiene torneos.');
    db.exec('BEGIN IMMEDIATE');
    try {
      run('DELETE FROM tournaments');
      for (const t of Object.keys(TABLAS)) {
        const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
        for (const fila of copias.flatMap((c) => c.respaldo[t])) {
          const k = cols.filter((c) => c in fila);
          run(`INSERT INTO ${t} (${k}) VALUES (${k.map(() => '?')})`, ...k.map((c) => fila[c]));
        }
      }
      run("INSERT INTO ajustes VALUES ('equipo',?) ON CONFLICT(clave) DO UPDATE SET valor=excluded.valor", copias[0].equipo);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  return { act, state, historial, ajuste, ids, vacio, copia, restaurar, actual: () => T().id };
}
