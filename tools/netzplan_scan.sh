#!/bin/bash
# ====================================================================
# netzplan_scan.sh – sucht alle Geräte in deinen Netzen (wie ein IP-Scanner)
# ====================================================================
# Läuft per Cron (alle 10 Minuten, als root – beim Proxmox-Skript eingerichtet):
#   bash /var/www/html/tools/netzplan_scan.sh
#
# Ablauf: alle Adressen anpingen → MAC-Adressen aus der ARP-Tabelle →
# Gerätenamen direkt bei den Geräten erfragen (mDNS/Bonjour, NetBIOS) und
# zur Not per DNS → scan.json im Netzplan-Ordner.
# Unabhängig von Router/Firewall: alles läuft nur auf der NAS.
# Geräte, die schon einmal gesehen wurden, merkt sich das Skript in
# tools/seen.tsv (für „zuletzt gesehen“).
# ====================================================================

SUBNET=""                  # nur Notlösung (erste drei Stellen, z. B. "192.168.1") – leer = automatisch die eigenen Netze des Servers
PARALLEL=64                # so viele Pings gleichzeitig
MAXHOSTS=1022              # größere Netze als /22 werden nur bis hierhin gescannt
# Welche Netze gescannt werden, stellst du im Netzplan unter „Netze“ ein
# (Häkchen „Scan“). Netze, in denen die NAS selbst keine Adresse hat, erreicht sie
# nur über den Router/die Firewall: Dort muss Ping von der NAS erlaubt sein, und
# MAC-Adressen bekommt man aus solchen Netzen nicht (nur IP + Name).

export PATH="/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
TOOLS="$(cd "$(dirname "$0")" && pwd)"
ZIEL="$(dirname "$TOOLS")"            # Netzplan-Ordner
SEEN="$TOOLS/seen.tsv"

# Seit Version 1.18 macht den Scan tools/scan.py (Python). Diese Datei reicht nur weiter, damit Cron-Zeilen, der
# Aufgabenplaner älterer Installationen und der systemd-Auftrag unverändert bleiben. Ohne Python 3 läuft die alte
# Bash-Fassung darunter weiter.
PY3="$(command -v python3)"
if [ -n "$PY3" ] && [ -f "$TOOLS/scan.py" ] && [ "${NP_BASH_SCAN:-}" != 1 ]; then exec "$PY3" "$TOOLS/scan.py" "$@"; fi
# Sicherung nie doppelt: alle Aufrufe von backup.py teilen sich diese Sperre
sicherung() { if command -v flock >/dev/null 2>&1; then ( flock -w "${1:-0}" 7 || exit 0; timeout 600 "$(command -v python3)" "$TOOLS/backup.py" "$ZIEL" >/dev/null 2>&1 ) 7>"$TOOLS/.backup.lock"
              else timeout 600 "$(command -v python3)" "$TOOLS/backup.py" "$ZIEL" >/dev/null 2>&1; fi; }

# ---------- Aufträge aus dem Browser (eigener Server: systemd startet das sofort, siehe tools/konsole_info.py) ----------
# „Jetzt sichern“, „Ziel testen“, Wiederherstellen → backup-anfrage.json · „Jetzt scannen“, neue Datenquelle → daten/scan-jetzt
if [ "$1" = "--auftrag" ]; then
    [ -f "$ZIEL/backup-anfrage.json" ] && { sicherung 900; rm -f "$ZIEL/backup-anfrage.json"; }   # rm: nie im Kreis auslösen
    if [ -f "$ZIEL/daten/scan-jetzt" ]; then rm -f "$ZIEL/daten/scan-jetzt"; NP_SPERRE_WARTEN=1 exec bash "$0" --einmal; fi
    exit 0
fi

# Nur ein Scan zur selben Zeit (wichtig bei „jede Minute“ und bei „Jetzt scannen“): läuft schon einer, hier aufhören –
# ein angeforderter Scan wartet stattdessen, bis der laufende fertig ist
if command -v flock >/dev/null 2>&1; then exec 8>"$TOOLS/.scan.lock"
    if [ "${NP_SPERRE_WARTEN:-}" = 1 ]; then flock -w 300 8 || exit 0; else flock -n 8 || exit 0; fi; fi
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
JETZT="$(date +%s)"

PY="$(command -v python3)"

# ---------- 0. Netze aus netzplan.json lesen ----------
# ergibt: $TMP/ziele (eine IP je Zeile) und $TMP/netze (CIDR je Zeile)
if [ -n "$PY" ] && [ -s "$ZIEL/netzplan.json" ]; then
    "$PY" - "$ZIEL/netzplan.json" "$TMP" "$MAXHOSTS" <<'PYEND' 2>/dev/null
import json, sys, ipaddress
src, tmp, cap = sys.argv[1], sys.argv[2], int(sys.argv[3])
try: plan = json.load(open(src, encoding='utf-8'))
except Exception: plan = {}
nets = plan.get('nets') or []
# Aufräumen: nach wie vielen Tagen unbekannte Geräte vergessen werden (0 = nie)
try: tage = int((plan.get('meta') or {}).get('forgetDays', 30))
except (TypeError, ValueError): tage = 30
open(tmp + '/tage', 'w').write(str(max(0, tage)) + '\n')
# „Jetzt aufräumen“ in den Einstellungen: alles, was beim Aufräumen offline war (zuletzt vor diesem Zeitpunkt), fällt weg
try: vor = int(float((plan.get('meta') or {}).get('forgetBefore') or 0))
except (TypeError, ValueError): vor = 0
open(tmp + '/vor', 'w').write(str(max(0, vor)) + '\n')
# Wie oft scannen (Minuten) – nur auf einem Server „nur für den Netzplan“ einstellbar (Cron)
try: abst = int((plan.get('meta') or {}).get('scanMinuten') or 10)
except (TypeError, ValueError): abst = 10
open(tmp + '/abstand', 'w').write(str(abst if abst in (1, 2, 5, 10) else 10) + '\n')
# MACs/IPs der eingetragenen Geräte – deren Verlauf bleibt immer erhalten
bek = set()
for d in plan.get('devices') or []:
    for i in [d] + list(d.get('extra') or []):
        m = str(i.get('mac') or '').strip().lower().replace('-', ':')
        if m: bek.add(m)
        if i.get('ip'): bek.add('ip:' + str(i['ip']).strip())
open(tmp + '/bekannte', 'w').write(''.join(b + '\n' for b in sorted(bek)) or '-\n')
seen, cidrs, ziele = set(), [], []
for n in nets:
    if not n.get('scan', True): continue
    try: net = ipaddress.ip_network(str(n.get('subnet', '')).strip(), strict=False)
    except ValueError: continue
    if net.version != 4 or net.prefixlen < 8 or str(net) in seen: continue
    seen.add(str(net)); cidrs.append(str(net))
    for k, h in enumerate(net.hosts()):
        if k >= cap: break
        ziele.append(str(h))
open(tmp + '/netze', 'w').write(''.join(c + '\n' for c in cidrs))
open(tmp + '/ziele', 'w').write(''.join(z + '\n' for z in dict.fromkeys(ziele)))
PYEND
fi
if [ ! -s "$TMP/netze" ] || [ ! -s "$TMP/ziele" ]; then
    # keine Netze im Netzplan: die privaten /24-Netze nehmen, in denen der Server selbst eine Adresse hat
    : > "$TMP/netze"; : > "$TMP/ziele"
    if [ -n "$SUBNET" ]; then PRE="$SUBNET"; else
        PRE="$(ip -4 -o addr show 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | grep -E '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)' | cut -d. -f1-3 | sort -u)"
    fi
    for p in $PRE; do echo "$p.0/24" >> "$TMP/netze"; seq 1 254 | sed "s/^/$p./" >> "$TMP/ziele"; done
    SUBNET="${SUBNET:-$(echo "$PRE" | head -1)}"
fi
# Hilfsfilter: nur Zeilen behalten, deren erste Spalte (IP) in einem gescannten Netz liegt
im_netz() {
    if [ -n "$PY" ]; then
        "$PY" -c '
import sys, ipaddress
nets = [ipaddress.ip_network(l.strip()) for l in open(sys.argv[1]) if l.strip()]
for line in sys.stdin:
    ip = line.split("\t", 1)[0].strip()
    try: a = ipaddress.ip_address(ip)
    except ValueError: continue
    if any(a in n for n in nets): sys.stdout.write(line)
' "$TMP/netze"
    else
        awk -v s="$SUBNET." 'index($1,s)==1'   # ohne Python nur das erste Netz
    fi
}

# ---------- 1. Ping an alle Adressen (parallel) ----------
i=0
while read -r ip; do
    ( ping -c 1 -W 1 "$ip" >/dev/null 2>&1 && echo "$ip" >> "$TMP/ping" ) &
    i=$((i+1)); [ $((i % PARALLEL)) -eq 0 ] && wait
done < "$TMP/ziele"
wait
touch "$TMP/ping"

# ---------- 2. MAC-Adressen aus der ARP-Tabelle ----------
# (auch Geräte, die Ping blockieren, antworten auf ARP)
if command -v ip >/dev/null 2>&1; then
    ip neigh show | awk '/lladdr/ && !/FAILED|INCOMPLETE/ {for(i=1;i<=NF;i++) if($i=="lladdr") print $1"\t"tolower($(i+1))}' | im_netz > "$TMP/arp"
else
    arp -an | awk '{ip=$2; gsub(/[()]/,"",ip)} $4 ~ /:/ {print ip"\t"tolower($4)}' | im_netz > "$TMP/arp"
fi
# eigene Adresse der NAS ergänzen (steht nicht in der eigenen ARP-Tabelle)
for dev in /sys/class/net/*; do
    n="$(basename "$dev")"; [ "$n" = "lo" ] && continue
    mac_eigen="$(tr 'A-F' 'a-f' < "$dev/address")"
    ip -4 -o addr show "$n" 2>/dev/null | awk '{print $4}' | cut -d/ -f1 | while read -r eigen_ip; do
        printf '%s\t%s\n' "$eigen_ip" "$mac_eigen"
    done | im_netz >> "$TMP/arp"
done

# ---------- 2b. Datenquellen (Einstellungen → Datenquellen: FRITZ!Box, UniFi) ----------
# Liefern MAC-Adressen, Namen und Online-Status auch aus Netzen, in die die NAS nur
# über Router/VPN hineinsieht (dort kommt bei der NAS keine MAC an).
touch "$TMP/quellen_hosts" "$TMP/qh" "$TMP/ping_q"; echo '[]' > "$TMP/quellen_status"; echo '[]' > "$TMP/quellen_info"
if [ -n "$PY" ] && [ -f "$TOOLS/quellen_abfrage.py" ] && [ -s "$ZIEL/netzplan.json" ]; then
    timeout 120 "$PY" "$TOOLS/quellen_abfrage.py" "$ZIEL/netzplan.json" "$ZIEL/quellen-geheim.php" "$TMP" 2>/dev/null
    [ -s "$TMP/quellen_status" ] || echo '[]' > "$TMP/quellen_status"
    [ -s "$TMP/quellen_info" ] || echo '[]' > "$TMP/quellen_info"
    # Rohdaten der Quellen (nur wenn im Netzplan zeitlich begrenzt eingeschaltet): über die Freigabe lesbar,
    # vom Webserver nicht auslieferbar (PHP-Abbruch am Anfang)
    if [ -s "$TMP/quellen_roh" ]; then
        { printf '<?php http_response_code(404); exit; ?>\n'; cat "$TMP/quellen_roh"; } > "$ZIEL/quellen-rohdaten.php.tmp" \
            && mv -f "$ZIEL/quellen-rohdaten.php.tmp" "$ZIEL/quellen-rohdaten.php" && chmod 644 "$ZIEL/quellen-rohdaten.php"
    else
        rm -f "$ZIEL/quellen-rohdaten.php"      # Mitschreiben aus → alte Rohdaten wegräumen
    fi
    # nur Geräte aus gescannten Netzen, verlässlichste Quelle zuerst (Spalte 6 = Rang)
    im_netz < "$TMP/quellen_hosts" | sort -t"$(printf '\t')" -k6,6nr > "$TMP/qh"
    # aktive Geräte: MAC ergänzen, wo die NAS selbst keine kennt (→ zählen damit auch als online).
    # Jede MAC nur einmal: was die NAS selbst sieht, hat Vorrang, danach die Quelle mit dem höchsten Rang –
    # so verschwindet nach einem IP-Wechsel die alte Adresse, auch wenn eine Quelle sie noch kurz meldet.
    awk -F'\t' -v OFS='\t' 'FILENAME==ARGV[1]{haveip[$1]=1; if($2!="") havemac[$2]=1; next}
        $4==1 && $2!="" && !($1 in haveip) && !($2 in havemac) {print $1,$2; haveip[$1]=1; havemac[$2]=1}' "$TMP/arp" "$TMP/qh" >> "$TMP/arp.q"
    cat "$TMP/arp.q" >> "$TMP/arp" 2>/dev/null
    awk -F'\t' '$4==1 && $2=="" {print $1}' "$TMP/qh" > "$TMP/ping_q"
fi

# alle gefundenen Adressen (Ping, ARP oder Datenquelle) zusammenführen
{ cut -f1 "$TMP/arp"; cat "$TMP/ping" "$TMP/ping_q"; } | sort -u | sort -t. -k1,1n -k2,2n -k3,3n -k4,4n > "$TMP/online"

# ---------- 3. Gerätenamen (parallel, je Gerät max. ~5 s) ----------
# Reihenfolge: mDNS (Handys, Apple, Drucker, Linux, Home Assistant) →
# NetBIOS (Windows, Samba) → DNS der NAS (falls dort Namen bekannt sind)
NMB="$(command -v nmblookup)"
name_von() {
    local ip="$1" n=""
    [ -n "$PY" ] && n="$(timeout 3 "$PY" "$TOOLS/mdns_name.py" "$ip" 2>/dev/null)"
    [ -z "$n" ] && [ -n "$NMB" ] && n="$(timeout 3 "$NMB" -A "$ip" 2>/dev/null | awk '/<00>/ && !/<GROUP>/ {print $1; exit}')"
    [ -z "$n" ] && n="$(timeout 3 nslookup "$ip" 2>/dev/null | awk -v ip="$ip" '
        /name = / {n=$NF}
        /^Address [0-9]+: / && $3==ip && NF>=4 {n=$4}
        END {sub(/\.$/,"",n); if(n ~ /in-addr\.arpa/) n=""; print n}')"
    printf '%s' "$n" | tr -d '\t\r\n"\\'
}
while read -r ip; do
    ( printf '%s\t%s\n' "$ip" "$(name_von "$ip")" >> "$TMP/names" ) &
done < "$TMP/online"
wait
touch "$TMP/names"

# ---------- 4. Ergebnis zusammenbauen ----------
# Spalten: ip, mac, name, ping(1/0)
awk -F'\t' -v OFS='\t' '
    FILENAME==ARGV[1] {mac[$1]=$2; next}
    FILENAME==ARGV[2] {nm[$1]=$2; next}
    FILENAME==ARGV[3] {pg[$1]=1; next}
    FILENAME==ARGV[4] {if($3!="" && !($1 in qn)) qn[$1]=$3; next}
    {print $1, mac[$1], (qn[$1]!=""?qn[$1]:nm[$1]), ($1 in pg)?1:0}   # Name aus Datenquelle (dort gepflegt) vor mDNS/NetBIOS/DNS
' "$TMP/arp" "$TMP/names" "$TMP/ping" "$TMP/qh" "$TMP/online" > "$TMP/aktuell"

# ---------- 4b. Hersteller aus der MAC-Adresse ----------
# Die IEEE-Herstellerliste wird einmal im Monat geladen (nur dafür braucht die
# NAS kurz Internet) und als kompakte Datei oui.idx gespeichert. Das Nachschlagen
# läuft danach komplett offline.
IDX="$TOOLS/oui.idx"
if [ ! -s "$IDX" ] || [ -n "$(find "$IDX" -mtime +30 2>/dev/null)" ]; then
    if curl -fsSL -A "Mozilla/5.0 (Netzplan)" --max-time 90 "https://standards-oui.ieee.org/oui/oui.csv" -o "$TMP/oui.csv" 2>/dev/null \
       && [ "$(wc -c < "$TMP/oui.csv")" -gt 500000 ]; then
        # Zeilen: Registry,Assignment,"Organization Name",Address → HEX6<TAB>Name
        awk 'NR>1 { r=$0; i=index(r,","); r=substr(r,i+1); i=index(r,","); a=substr(r,1,i-1); r=substr(r,i+1)
                    if (substr(r,1,1)=="\"") { r=substr(r,2); j=index(r,"\""); n=substr(r,1,j-1) } else { j=index(r,","); n=(j?substr(r,1,j-1):r) }
                    gsub(/\t/," ",n); if (length(a)==6) print toupper(a) "\t" n }' "$TMP/oui.csv" > "$TMP/oui.idx" \
            && [ -s "$TMP/oui.idx" ] && mv -f "$TMP/oui.idx" "$IDX"
    fi
fi
touch "$IDX"

# Verlauf: seen.tsv = mac/ip-Schlüssel, ip, mac, name, zuerst, zuletzt
touch "$SEEN"
awk -F'\t' -v OFS='\t' -v now="$JETZT" '
    FILENAME==ARGV[1] {key=$1; ip[key]=$2; mac[key]=$3; nm[key]=$4; first[key]=$5; last[key]=$6; next}
    {key=($2!="")?$2:"ip:"$1
     if(!(key in first)) first[key]=now
     ip[key]=$1; mac[key]=$2; if($3!="") nm[key]=$3; last[key]=now}
    END {for(k in first) print k, ip[k], mac[k], nm[k], first[k], last[k]}
' "$SEEN" "$TMP/aktuell" > "$TMP/seen" && mv -f "$TMP/seen" "$SEEN"
# Dubletten auflösen: Wurde eine IP früher nur per Ping gesehen (Schlüssel „ip:…“, ohne MAC) und gibt es
# inzwischen einen Eintrag mit MAC für dieselbe IP (z. B. aus einer Datenquelle), fällt der alte weg.
awk -F'\t' -v OFS='\t' '
    NR==FNR { if ($1 !~ /^ip:/ && $3 != "") { if (!($2 in macz) || $6 > macz[$2]) macz[$2]=$6 } next }
    !($1 ~ /^ip:/ && ($2 in macz) && macz[$2] >= $6)
' "$SEEN" "$SEEN" > "$TMP/seen3" && mv -f "$TMP/seen3" "$SEEN"

# Unbekannte Geräte, die länger als die eingestellte Zahl Tage nicht mehr da waren, vergessen
# (nur wenn die Liste der eingetragenen Geräte gelesen werden konnte – sonst bleibt alles)
TAGE="$(cat "$TMP/tage" 2>/dev/null)"
VOR="$(cat "$TMP/vor" 2>/dev/null)"; [[ "$VOR" =~ ^[0-9]+$ ]] || VOR=0
GRENZE=0; [ "${TAGE:-0}" -gt 0 ] 2>/dev/null && GRENZE=$((JETZT - TAGE*86400))
[ "$VOR" -gt "$GRENZE" ] && GRENZE=$VOR
if [ -s "$TMP/bekannte" ] && [ "$GRENZE" -gt 0 ]; then
    awk -F'\t' -v OFS='\t' -v grenze="$GRENZE" '
        FILENAME==ARGV[1] {bek[$1]=1; next}
        ($6+0 >= grenze) || ($1 in bek) || (("ip:"$2) in bek)
    ' "$TMP/bekannte" "$SEEN" > "$TMP/seen2" && mv -f "$TMP/seen2" "$SEEN"
fi
chmod 600 "$SEEN"

# Hersteller für alle bekannten MACs nachschlagen (eine awk-Runde)
# zweite Stelle 2/6/A/E = „lokal vergebene“ MAC: zufällige Adresse (privates WLAN bei Handys/Tablets)
cut -f3 "$SEEN" | awk -v idx="$IDX" -v OFS='\t' '
    BEGIN { while ((getline l < idx) > 0) { split(l, f, "\t"); v[f[1]] = f[2] } }
    $1 != "" { m=toupper($1); gsub(/[^0-9A-F]/,"",m); k=substr(m,1,6); s=substr(m,2,1)
               if (s ~ /[26AE]/) print $1, "zufällige MAC (privat)"; else print $1, (k in v ? v[k] : "") }' > "$TMP/vendor"
declare -A VENDOR
while IFS='|' read -r m vname; do VENDOR["$m"]="$vname"; done < <(tr '\t' '|' < "$TMP/vendor")

# ---------- 4c. Scan-Abstand (⚙ Netzwerk-Scan → „Wie oft“): Cron-Zeile anpassen – nur auf einem eigenen Server ----------
ABSTAND="$(cat "$TMP/abstand" 2>/dev/null)"; [[ "$ABSTAND" =~ ^(1|2|5|10)$ ]] || ABSTAND=10
EINSTELLBAR=false
if [ -f /etc/netzplan/eigener-server ] && [ -f /etc/cron.d/netzplan ] && [ -w /etc/cron.d/netzplan ]; then
    EINSTELLBAR=true
    if [ "$ABSTAND" = 1 ]; then MIN='*'; else MIN="*/$ABSTAND"; fi
    ZEILE="$MIN * * * * root bash $TOOLS/netzplan_scan.sh >/dev/null 2>&1"
    [ "$(cat /etc/cron.d/netzplan)" = "$ZEILE" ] || printf '%s\n' "$ZEILE" > /etc/cron.d/netzplan
else
    ABSTAND=10
fi

# ---------- 5. scan.json schreiben ----------
json_esc() { printf '%s' "$1" | tr -d '\000-\037' | sed 's/\\/\\\\/g; s/"/\\"/g'; }   # Steuerzeichen raus: sonst ungültiges JSON
{
    ERST_NETZ="$(head -1 "$TMP/netze")"; SUBNETZ_ALT="$SUBNET"
    case "$ERST_NETZ" in *.0/24) SUBNETZ_ALT="${ERST_NETZ%.0/24}";; esac
    NETZE_JSON="$(awk 'BEGIN{ORS=""} {printf "%s\"%s\"", (NR>1?",":""), $1}' "$TMP/netze")"
    # "pflege": true → der Plan wird hier auf der NAS nachgezogen (tools/plan_pflege.py), der Browser macht es nicht mehr selbst
    printf '{"zeit":%s,"abstand":'"$ABSTAND"',"abstand_einstellbar":'"$EINSTELLBAR"',"dauer":%s,"ordner":"%s","python":%s,"pflege":%s,"subnetz":"%s","netze":[%s],"quellen":%s,"geraeteinfo":%s,"online":[' "$JETZT" "$(( $(date +%s) - JETZT ))" "$(json_esc "$ZIEL")" "$([ -n "$PY" ] && echo true || echo false)" "$([ -n "$PY" ] && [ -f "$TOOLS/plan_pflege.py" ] && echo true || echo false)" "$SUBNETZ_ALT" "$NETZE_JSON" "$(cat "$TMP/quellen_status")" "$(cat "$TMP/quellen_info")"
    erst=1
    while IFS='|' read -r ip mac name ping; do
        [ $erst -eq 1 ] || printf ','; erst=0
        printf '{"ip":"%s","mac":"%s","name":"%s","hersteller":"%s","ping":%s}' "$ip" "$mac" "$(json_esc "$name")" "$(json_esc "${mac:+${VENDOR[$mac]}}")" "${ping:-0}"
    done < <(tr '\t' '|' < "$TMP/aktuell")
    printf '],"bekannt":['
    erst=1
    while IFS='|' read -r key ip mac name first last; do
        [ $erst -eq 1 ] || printf ','; erst=0
        printf '{"ip":"%s","mac":"%s","name":"%s","hersteller":"%s","zuerst":%s,"zuletzt":%s}' "$ip" "$mac" "$(json_esc "$name")" "$(json_esc "${mac:+${VENDOR[$mac]}}")" "$first" "$last"
    done < <(tr '\t' '|' < "$SEEN")
    printf ']}\n'
} > "$ZIEL/scan.json.tmp" && mv -f "$ZIEL/scan.json.tmp" "$ZIEL/scan.json"

# Rechte wie der Netzplan-Ordner (lesbar für den Webserver)
BESITZER="$(stat -c '%U:%G' "$ZIEL/netzplan.json" 2>/dev/null)"
[ -n "$BESITZER" ] && chown "$BESITZER" "$ZIEL/scan.json" 2>/dev/null
chmod 644 "$ZIEL/scan.json"

# ---------- 5b. Plan pflegen: IP/MAC nachziehen, Modell eintragen – auch wenn niemand den Netzplan offen hat ----------
[ -n "$PY" ] && [ -f "$TOOLS/plan_pflege.py" ] && timeout 60 "$PY" "$TOOLS/plan_pflege.py" "$ZIEL" >/dev/null 2>&1

# ---------- 6. Backup (⚙ Einstellungen → Daten): täglich automatisch oder auf Anforderung aus dem Browser ----------
[ -n "$PY" ] && [ -f "$TOOLS/backup.py" ] && sicherung 0

# ---------- 7. Automatische Updates (⚙ Einstellungen → Version & Update), nur wenn eingeschaltet, einmal am Tag ----------
[ -n "$PY" ] && [ -f "$TOOLS/auto_update.py" ] && timeout 300 "$PY" "$TOOLS/auto_update.py" "$ZIEL" >/dev/null 2>&1

# ---------- 8. Neustart/Herunterfahren aus dem Browser – nur auf einem Server „nur für den Netzplan“ (tools/eigener_server.sh) ----------
[ -n "$PY" ] && [ -f /etc/netzplan/eigener-server ] && [ -f "$ZIEL/daten/server-befehl.php" ] && "$PY" "$TOOLS/server_befehl.py" >/dev/null 2>&1

# ---------- 9. Begrüßung in der Konsole aktualisieren (nur auf einem Server „nur für den Netzplan“) ----------
[ -n "$PY" ] && [ -f /etc/netzplan/eigener-server ] && [ -f "$TOOLS/konsole_info.py" ] && "$PY" "$TOOLS/konsole_info.py" --schreiben >/dev/null 2>&1

# ---------- 10. Bereitschaft bis zum nächsten Lauf: Anforderungen aus dem Browser sofort erledigen ----------
# Statt bis zu 10 Minuten zu warten, bleibt das Skript nach dem Scan bis kurz vor dem nächsten Lauf wach und schaut alle
# 3 Sekunden nach: „Ziel testen“/„Jetzt sichern“/Wiederherstellen (backup-anfrage.json), Neustart des Servers und
# „Jetzt scannen“ (daten/scan-jetzt, z. B. nach dem Anlegen einer Datenquelle). Gilt überall – Proxmox, Linux (und ältere Synology-Installationen).
# Nur ein Wartender zur selben Zeit (flock); fehlt flock, wird nicht gewartet und alles läuft wie bisher alle 10 Minuten.
if [ "$1" != "--einmal" ] && [ "$1" != "--zeigen" ] && [ -t 0 ] && [ "${NP_WARTEN:-}" != 1 ]; then :; # in der Konsole von Hand gestartet: nicht warten
elif [ "$1" != "--einmal" ] && [ "$1" != "--zeigen" ] && command -v flock >/dev/null 2>&1; then
  exec 8>&-   # Scan-Sperre freigeben – ein angeforderter Scan muss sie bekommen können
  exec 9>"$TOOLS/.bereit.lock"
  if flock -n 9; then
    ENDE=$(( JETZT + ABSTAND*60 - 40 ))   # bis 40 s vor dem nächsten regulären Lauf
    while [ "$(date +%s)" -lt "$ENDE" ]; do
      sleep 3
      if [ -f "$ZIEL/daten/scan-jetzt" ]; then
        rm -f "$ZIEL/daten/scan-jetzt"
        bash "$0" --einmal >/dev/null 2>&1
      else
        [ -n "$PY" ] && [ -f "$ZIEL/backup-anfrage.json" ] && sicherung 0
        [ -n "$PY" ] && [ -f /etc/netzplan/eigener-server ] && [ -f "$ZIEL/daten/server-befehl.php" ] && "$PY" "$TOOLS/server_befehl.py" >/dev/null 2>&1
      fi
    done
  fi
fi

[ "$1" = "--zeigen" ] && { echo "Online: $(wc -l < "$TMP/aktuell") Geräte  (IP | MAC | Name | Hersteller | Ping)"; while IFS='|' read -r ip mac name ping; do echo "$ip | $mac | ${name:--} | ${mac:+${VENDOR[$mac]}} | Ping $ping"; done < <(tr '\t' '|' < "$TMP/aktuell"); }
exit 0
