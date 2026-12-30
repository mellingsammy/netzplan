-- Netzplan-Datenbank (daten/netzplan.db, SQLite) – nur was ständig wächst.
-- Plan, Konten und Einstellungen bleiben lesbare Dateien. Gelesen von _db.php (PHP) und tools/datenbank.py (Python);
-- beide legen fehlende Tabellen selbst an. Neue Spalten nur mit Standardwert ergänzen (ältere Programme lesen weiter).
CREATE TABLE IF NOT EXISTS info (k TEXT PRIMARY KEY, v TEXT);
-- Änderungen am Plan (früher netzplan.json → log)
CREATE TABLE IF NOT EXISTS plan_log (id INTEGER PRIMARY KEY, t TEXT NOT NULL, msg TEXT NOT NULL, user TEXT NOT NULL DEFAULT '', UNIQUE(t, msg));
CREATE INDEX IF NOT EXISTS plan_log_t ON plan_log(t);
-- Anmeldeversuche und Änderungen an Konten (früher daten/anmeldungen.php)
CREATE TABLE IF NOT EXISTS anmeldungen (id INTEGER PRIMARY KEY, zeit INTEGER NOT NULL, name TEXT NOT NULL DEFAULT '', kid TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '', geraet TEXT NOT NULL DEFAULT '', ok INTEGER NOT NULL DEFAULT 0, text TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS anmeldungen_zeit ON anmeldungen(zeit);
-- Geräte, die der Scan gesehen hat (früher tools/seen.tsv)
CREATE TABLE IF NOT EXISTS gesehen (schluessel TEXT PRIMARY KEY, ip TEXT NOT NULL DEFAULT '', mac TEXT NOT NULL DEFAULT '', name TEXT NOT NULL DEFAULT '',
  zuerst INTEGER NOT NULL DEFAULT 0, zuletzt INTEGER NOT NULL DEFAULT 0);
-- Online-Verlauf je Gerät (früher daten/verlauf.php): Stand und Wechsel online/offline
CREATE TABLE IF NOT EXISTS vl_geraet (schluessel TEXT PRIMARY KEY, ip TEXT NOT NULL DEFAULT '', n TEXT NOT NULL DEFAULT '', z INTEGER NOT NULL DEFAULT 0,
  f INTEGER NOT NULL DEFAULT 0, gm INTEGER, gs INTEGER);
CREATE TABLE IF NOT EXISTS vl_wechsel (schluessel TEXT NOT NULL, t INTEGER NOT NULL, an INTEGER NOT NULL, PRIMARY KEY (schluessel, t));
