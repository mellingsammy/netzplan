#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
notfall_zugang.py – Zugang zum Netzplan zurückholen, wenn Passwort oder Code-App verloren sind.

Auf dem Server als root ausführen (ohne root-Teil: tools/ im Netzplan-Ordner statt /usr/local/lib/netzplan/tools/):
    sudo python3 /usr/local/lib/netzplan/tools/notfall_zugang.py            zeigt alle Konten
    sudo python3 /usr/local/lib/netzplan/tools/notfall_zugang.py NAME       erzeugt einen Notfall-Code für dieses Konto (1 Stunde gültig)
    sudo python3 /usr/local/lib/netzplan/tools/notfall_zugang.py --entsperren   hebt alle Sperren nach Fehlversuchen auf

Den Code dann im Browser unter …/anmelden.php?notfall eingeben (die Seite gibt es nur, solange ein Code gültig ist),
ein neues Passwort setzen und die Code-App neu einrichten. Über den Browser allein lässt sich das bewusst nicht machen.
"""
import os, sys, time, hashlib, secrets

sys.path.insert(0, os.path.dirname(os.path.realpath(__file__)))
from gemeinsam import SKRIPTE, gibt_es, lies_daten as lesen, schreibe_daten as schreiben   # noqa: E402


def main():
    konten = lesen('konten', {'konten': []}).get('konten', [])
    if not konten and gibt_es('daten', 'konten.php'):
        print('Die Kontendatei (daten/konten.php) ist beschädigt. Bitte aus der letzten Sicherung zurückholen.')
        sys.exit(1)
    if not konten:
        print('Es gibt noch keine Konten. Beim nächsten Aufruf des Netzplans im Browser wird das erste Konto angelegt.')
        return
    arg = sys.argv[1] if len(sys.argv) > 1 else ''
    if arg == '--entsperren':
        schreiben('sperren', {})
        print('Alle Sperren nach Fehlversuchen sind aufgehoben.')
        return
    if not arg:
        print('Konten:')
        for k in konten:
            print('  %-24s %s%s' % (k.get('name', ''), 'Admin' if k.get('admin') else 'Rechte: ' + (', '.join(k.get('rechte') or []) or 'nur ansehen'),
                                    '' if (k.get('totps') or k.get('totp')) else '  (Code-App noch nicht eingerichtet)'))
        print(f'\nNotfall-Code erzeugen:  sudo python3 {SKRIPTE}/notfall_zugang.py NAME')
        return
    k = next((k for k in konten if k.get('name', '').lower() == arg.strip().lower()), None)
    if not k:
        print('Kein Konto mit dem Namen „%s“. Ohne Namen aufrufen, um alle Konten zu sehen.' % arg)
        sys.exit(1)
    alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    code = ''.join(secrets.choice(alphabet) for _ in range(10))
    schreiben('notfall', {'name': k['name'], 'hash': hashlib.sha256(code.encode()).hexdigest(), 'bis': int(time.time()) + 3600})
    schreiben('sperren', {})
    print('Notfall-Code für „%s“ (1 Stunde gültig, nur einmal benutzbar):\n\n    %s-%s\n' % (k['name'], code[:5], code[5:]))
    print('Im Browser die Anmeldeseite mit ?notfall am Ende öffnen, z. B. https://netzplan.beispiel.de/anmelden.php?notfall')
    print('→ Name, Code und ein neues Passwort eingeben. Die Seite gibt es nur, solange der Code gültig ist.')
    print('Danach wird die Code-App neu eingerichtet.')


if __name__ == '__main__':
    main()
