import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS tournaments (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'inscripcion',   -- inscripcion | en_curso | finalizado
      group_size INTEGER NOT NULL DEFAULT 0,        -- 0 = automático
      qualify INTEGER NOT NULL DEFAULT 0,
      next_number INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
    );
    CREATE TABLE IF NOT EXISTS participants (
      id INTEGER PRIMARY KEY,
      tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
      number INTEGER NOT NULL,
      first_name TEXT NOT NULL,
      last_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'inscrito',      -- inscrito | compitiendo | clasificado | eliminado | finalista | campeon | segundo | tercero
      final_position INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
      UNIQUE (tournament_id, number)
    );
    CREATE TABLE IF NOT EXISTS rounds (
      id INTEGER PRIMARY KEY,
      tournament_id INTEGER NOT NULL REFERENCES tournaments(id),
      idx INTEGER NOT NULL,
      name TEXT NOT NULL DEFAULT '',
      group_size INTEGER NOT NULL,
      qualify INTEGER NOT NULL,
      UNIQUE (tournament_id, idx)
    );
    CREATE TABLE IF NOT EXISTS matches (
      id INTEGER PRIMARY KEY,
      round_id INTEGER NOT NULL REFERENCES rounds(id) ON DELETE CASCADE,
      pos INTEGER NOT NULL,
      kind TEXT NOT NULL DEFAULT 'normal',          -- normal | final | tercero
      lane INTEGER NOT NULL,                        -- bolirrana 1..8
      turn INTEGER NOT NULL DEFAULT 1,              -- tanda
      q_target INTEGER NOT NULL,                    -- clasificados configurados
      qualifiers INTEGER NOT NULL DEFAULT 1,        -- clasificados efectivos
      status TEXT NOT NULL DEFAULT 'pendiente'      -- pendiente | terminado
    );
    CREATE TABLE IF NOT EXISTS match_slots (
      id INTEGER PRIMARY KEY,
      match_id INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      pos INTEGER NOT NULL,
      participant_id INTEGER REFERENCES participants(id),
      src_match_id INTEGER REFERENCES matches(id) ON DELETE CASCADE,
      src_kind TEXT,                                -- C = clasificado, P = perdedor
      src_rank INTEGER,
      result TEXT,                                  -- C = clasificó, E = eliminado
      place INTEGER
    );
    CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS ix_slots_match ON match_slots(match_id);
    CREATE INDEX IF NOT EXISTS ix_slots_src ON match_slots(src_match_id);
  `);
  return db;
}
