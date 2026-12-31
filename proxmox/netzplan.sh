#!/usr/bin/env bash
# ============================================================================================
#  Netzplan für Proxmox VE – erstellt einen Container (LXC) oder eine VM und installiert alles.
#
#  In Proxmox links den Server (Node) anklicken → „>_ Shell“ → einfügen:
#    bash -c "$(wget -qLO - https://raw.githubusercontent.com/mellingsammy/netzplan/main/proxmox/netzplan.sh)"
#
#  Fragt Art (Container/VM), ID, Name, Root-Passwort, Netz und Speicher ab, richtet Apache, PHP,
#  Python und den Netzwerk-Scan ein und zeigt am Ende die Adresse für den Browser.
#  Lizenz: AGPL-3.0 – https://github.com/mellingsammy/netzplan
# ============================================================================================
set -Eeuo pipefail

REPO_RAW="${NETZPLAN_REPO_RAW:-https://raw.githubusercontent.com/mellingsammy/netzplan/main}"
INSTALLER_URL="${NETZPLAN_INSTALLER_URL:-$REPO_RAW/dist/netzplan-installer.php}"
TITEL="Netzplan für Proxmox"

# ---------- Ausgabe ----------
GR=$'\e[32m'; RT=$'\e[31m'; GB=$'\e[33m'; BL=$'\e[36m'; FT=$'\e[1m'; NO=$'\e[0m'
info()  { echo -e " ${BL}➜${NO} $*"; }
ok()    { echo -e " ${GR}✓${NO} $*"; }
warn()  { echo -e " ${GB}!${NO} $*"; }
fehler(){ echo -e "\n ${RT}✗ $*${NO}\n" >&2; exit 1; }
trap 'fehler "Abgebrochen in Zeile $LINENO (Befehl: $BASH_COMMAND). Bis hierhin angelegte Container/VMs bitte in Proxmox prüfen."' ERR
abbruch(){ clear; echo -e "\n Abgebrochen – es wurde nichts angelegt.\n"; exit 0; }

# ---------- Voraussetzungen ----------
[ "$(id -u)" -eq 0 ] || fehler "Bitte als root in der Proxmox-Shell ausführen."
command -v pveversion >/dev/null 2>&1 || fehler "Das ist kein Proxmox-Server. Das Skript muss in der Shell des Proxmox-Servers laufen (links den Node anklicken → „>_ Shell“)."
command -v whiptail  >/dev/null 2>&1 || fehler "whiptail fehlt (apt install whiptail)."
command -v pct >/dev/null 2>&1 && command -v qm >/dev/null 2>&1 || fehler "pct/qm nicht gefunden."

wt() { whiptail --backtitle "$TITEL" "$@" 3>&1 1>&2 2>&3; }

wt --title "Netzplan" --yesno "Dieses Skript erstellt einen neuen Container oder eine VM und installiert darin den Netzplan.\n\nDu wirst nach Name, ID, Root-Passwort und Netzwerk gefragt. Danach läuft alles von selbst (ca. 2–5 Minuten).\n\nAm Ende bekommst du die Adresse, die du im Browser öffnest – dort führt der Einrichtungsassistent weiter.\n\nLos geht's?" 16 70 || abbruch

# ---------- Art ----------
ART=$(wt --title "Art" --radiolist "Container oder VM?\n\nFür den Netzplan macht es keinen Unterschied – ein Container ist kleiner und schneller.\n(Leertaste wählt, Enter bestätigt)" 16 72 2 \
  "lxc" "Container (LXC) – 512 MB Arbeitsspeicher, 4 GB Speicherplatz – empfohlen" ON \
  "vm"  "Virtuelle Maschine – 1 GB Arbeitsspeicher, 8 GB Speicherplatz" OFF) || abbruch

# ---------- ID und Name ----------
NEXTID=$(pvesh get /cluster/nextid 2>/dev/null || echo 100)
while :; do
  ID=$(wt --title "ID" --inputbox "ID für den neuen ${ART^^}:" 9 60 "$NEXTID") || abbruch
  [[ "$ID" =~ ^[0-9]+$ ]] && [ "$ID" -ge 100 ] || { wt --msgbox "Bitte eine Zahl ab 100." 8 50; continue; }
  if pct status "$ID" >/dev/null 2>&1 || qm status "$ID" >/dev/null 2>&1; then wt --msgbox "Die ID $ID ist schon vergeben." 8 50; continue; fi
  break
done
while :; do
  NAME=$(wt --title "Name" --inputbox "Name (Hostname, nur Buchstaben, Zahlen und -):" 9 60 "netzplan") || abbruch
  [[ "$NAME" =~ ^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$ ]] && break
  wt --msgbox "Ungültiger Name. Erlaubt: Buchstaben, Zahlen und Bindestrich (nicht am Anfang/Ende)." 8 70
done

# ---------- Root-Passwort ----------
while :; do
  PW1=$(wt --title "Root-Passwort" --passwordbox "Root-Passwort für den ${ART^^} (mindestens 8 Zeichen).\nDamit meldest du dich in Proxmox an der Konsole an – nicht im Netzplan." 10 70) || abbruch
  [ "${#PW1}" -ge 8 ] || { wt --msgbox "Bitte mindestens 8 Zeichen." 8 40; continue; }
  PW2=$(wt --title "Root-Passwort" --passwordbox "Passwort wiederholen:" 9 60) || abbruch
  [ "$PW1" = "$PW2" ] && break
  wt --msgbox "Die Passwörter stimmen nicht überein." 8 45
done
PW="$PW1"; unset PW1 PW2

# ---------- Netzwerk ----------
mapfile -t BRIDGES < <(ls /sys/class/net 2>/dev/null | grep -E '^vmbr' || true)
[ "${#BRIDGES[@]}" -gt 0 ] || BRIDGES=(vmbr0)
if [ "${#BRIDGES[@]}" -eq 1 ]; then BR="${BRIDGES[0]}"; else
  L=(); for b in "${BRIDGES[@]}"; do a=$(ip -4 -o addr show "$b" 2>/dev/null | awk '{print $4}' | head -1); L+=("$b" "${a:-–}" "$([ "$b" = vmbr0 ] && echo ON || echo OFF)"); done
  BR=$(wt --title "Netzwerk" --radiolist "An welche Bridge? (das Netz, dessen Geräte der Netzplan sehen soll)" 15 70 6 "${L[@]}") || abbruch
fi
NETZART=$(wt --title "IP-Adresse" --radiolist "Wie bekommt der Netzplan seine Adresse?\n\nEmpfehlung: feste IP – dann ändert sich die Adresse nie." 14 70 2 \
  "fest" "Feste IP-Adresse (empfohlen)" ON "dhcp" "Automatisch vom Router (DHCP)" OFF) || abbruch
IPCFG="ip=dhcp"; GW=""; IPADR=""
HOSTNETZ=$(ip -4 -o addr show "$BR" 2>/dev/null | awk '{print $4}' | head -1)
HOSTGW=$(ip -4 route show default 2>/dev/null | awk '{print $3}' | head -1)
if [ "$NETZART" = "fest" ]; then
  VORSCHLAG=""; [ -n "$HOSTNETZ" ] && VORSCHLAG="${HOSTNETZ%.*}.50/${HOSTNETZ#*/}"
  while :; do
    IPADR=$(wt --title "Feste IP" --inputbox "IP-Adresse mit Netzmaske (z. B. 192.168.1.50/24).\nDer Proxmox-Server selbst hat: ${HOSTNETZ:-?}" 10 70 "$VORSCHLAG") || abbruch
    [[ "$IPADR" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}/[0-9]{1,2}$ ]] && break
    wt --msgbox "Bitte in der Form 192.168.1.50/24 eingeben." 8 50
  done
  while :; do
    GW=$(wt --title "Gateway" --inputbox "Router / Gateway:" 9 60 "${HOSTGW:-}") || abbruch
    [[ "$GW" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] && break
    wt --msgbox "Bitte eine IP-Adresse eingeben, z. B. 192.168.1.1" 8 55
  done
  ping -c1 -W1 "${IPADR%/*}" >/dev/null 2>&1 && { wt --yesno "Achtung: ${IPADR%/*} antwortet schon – die Adresse scheint belegt zu sein.\n\nTrotzdem verwenden?" 10 60 || abbruch; }
  IPCFG="ip=$IPADR,gw=$GW"
fi
VLAN=$(wt --title "VLAN" --inputbox "VLAN-Tag (leer lassen, wenn du keine VLANs nutzt):" 9 60 "") || abbruch
[ -z "$VLAN" ] || [[ "$VLAN" =~ ^[0-9]{1,4}$ ]] || fehler "Ungültiger VLAN-Tag: $VLAN"

# ---------- Speicher ----------
INHALT=$([ "$ART" = lxc ] && echo rootdir || echo images)
mapfile -t ST < <(pvesm status -content "$INHALT" 2>/dev/null | awk 'NR>1 && $3=="active"{print $1" "$2" "int($6/1048576)}')
[ "${#ST[@]}" -gt 0 ] || fehler "Kein Speicher für $INHALT gefunden."
if [ "${#ST[@]}" -eq 1 ]; then STORAGE="${ST[0]%% *}"; else
  L=(); erst=ON; for z in "${ST[@]}"; do set -- $z; L+=("$1" "$2, $3 GB frei" "$erst"); erst=OFF; done
  STORAGE=$(wt --title "Speicher" --radiolist "Wo soll der ${ART^^} liegen?" 15 70 6 "${L[@]}") || abbruch
fi

# ---------- Größe ----------
if [ "$ART" = lxc ]; then CORES=1; RAM=512; DISK=4; else CORES=1; RAM=1024; DISK=8; fi
if wt --title "Größe" --yesno "Vorschlag:\n\n  Prozessor:        ${CORES} Kern\n  Arbeitsspeicher:  ${RAM} MB (RAM)\n  Speicherplatz:    ${DISK} GB (virtuelle Festplatte)\n\nDas reicht für den Netzplan gut. Passt das?\n(„Nein“ = selbst festlegen)" 15 64; then :; else
  CORES=$(wt --inputbox "Prozessor-Kerne:" 8 40 "$CORES") || abbruch
  RAM=$(wt --inputbox "Arbeitsspeicher (RAM) in MB:" 8 50 "$RAM") || abbruch
  DISK=$(wt --inputbox "Speicherplatz (virtuelle Festplatte) in GB:" 8 56 "$DISK") || abbruch
  [[ "$CORES$RAM$DISK" =~ ^[0-9]+$ ]] || fehler "Bitte nur Zahlen."
fi

# ---------- Zusammenfassung ----------
wt --title "Zusammenfassung" --yesno "So wird es angelegt:\n
  Art:       $([ "$ART" = lxc ] && echo "Container (LXC)" || echo "Virtuelle Maschine")
  ID / Name: $ID / $NAME
  Netz:      $BR$([ -n "$VLAN" ] && echo ", VLAN $VLAN"), $([ "$NETZART" = fest ] && echo "$IPADR, Gateway $GW" || echo "DHCP")
  Speicher:  $STORAGE
  Größe:     $CORES Kern, $RAM MB Arbeitsspeicher, $DISK GB Speicherplatz
  Start:     automatisch beim Hochfahren von Proxmox\n\nJetzt anlegen?" 18 72 || abbruch
clear
echo -e "\n ${FT}Netzplan wird eingerichtet …${NO}\n"

# ---------- Einrichtung im Gast (gleich für Container und VM) ----------
HOSTTZ="$(timedatectl show -p Timezone --value 2>/dev/null || cat /etc/timezone 2>/dev/null || echo Europe/Berlin)"   # Zeitzone wie der Proxmox-Server
[ -f "/usr/share/zoneinfo/$HOSTTZ" ] || HOSTTZ=Europe/Berlin
read -r -d '' SETUP <<EOF || true
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq apache2 libapache2-mod-php php-curl php-mbstring php-xml php-sqlite3 python3 iputils-ping fping arp-scan samba-common-bin wget ca-certificates cron libcap2-bin >/dev/null
setcap cap_net_raw+ep "\$(readlink -f "\$(command -v ping)")" || true   # in der Container-Vorlage fehlt das Recht oft
ln -sf "/usr/share/zoneinfo/$HOSTTZ" /etc/localtime && echo "$HOSTTZ" > /etc/timezone   # Sicherung und Updates zur richtigen Uhrzeit
apt-get install -y -qq unattended-upgrades >/dev/null   # Sicherheitsupdates für Debian automatisch
printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
a2enmod -q headers rewrite >/dev/null
sed -i '/<Directory \/var\/www\/>/,/<\/Directory>/ s/AllowOverride None/AllowOverride All/' /etc/apache2/apache2.conf
PHPINI=\$(ls /etc/php/*/apache2/php.ini | head -1); sed -i 's/^upload_max_filesize.*/upload_max_filesize = 256M/; s/^post_max_size.*/post_max_size = 260M/' "\$PHPINI"
wget -q -O /tmp/netzplan-installer.php "$INSTALLER_URL"
php /tmp/netzplan-installer.php --ziel /var/www/html
rm -f /tmp/netzplan-installer.php
chown -R www-data:www-data /var/www/html
echo '*/10 * * * * root bash /var/www/html/tools/netzplan_scan.sh >/dev/null 2>&1' > /etc/cron.d/netzplan
systemctl enable -q --now cron apache2
bash /var/www/html/tools/eigener_server.sh >/dev/null   # eigener Container/VM: Neustart und Herunterfahren aus dem Netzplan erlauben
systemctl restart apache2
(bash /var/www/html/tools/netzplan_scan.sh >/dev/null 2>&1 &)
EOF

NET0_TAG=""; [ -n "$VLAN" ] && NET0_TAG=",tag=$VLAN"
beschreibung(){ printf '## Netzplan\n\nIm Browser öffnen: http://%s/\n\nUpdates: im Netzplan unter Einstellungen → Version & Update\n\nhttps://github.com/mellingsammy/netzplan\n' "$1"; }

if [ "$ART" = lxc ]; then
  # Vorlage (Debian 12) besorgen
  TSPEICHER=$(pvesm status -content vztmpl 2>/dev/null | awk 'NR>1 && $3=="active"{print $1; exit}'); TSPEICHER="${TSPEICHER:-local}"
  info "Suche Debian-12-Vorlage …"
  pveam update >/dev/null 2>&1 || warn "Vorlagenliste konnte nicht aktualisiert werden – versuche es mit der vorhandenen."
  TPL=$(pveam available --section system 2>/dev/null | awk '/debian-12-standard/{print $2}' | sort -V | tail -1)
  [ -n "$TPL" ] || fehler "Keine Debian-12-Vorlage gefunden (Internetverbindung des Proxmox-Servers prüfen)."
  if ! pveam list "$TSPEICHER" 2>/dev/null | grep -q "$TPL"; then info "Lade $TPL …"; pveam download "$TSPEICHER" "$TPL" >/dev/null; fi
  ok "Vorlage: $TPL"
  info "Lege Container $ID an …"
  TZOPT=(); pct help create 2>/dev/null | grep -q -- '-timezone' && TZOPT=(--timezone host)
  pct create "$ID" "$TSPEICHER:vztmpl/$TPL" --hostname "$NAME" --password "$PW" --cores "$CORES" --memory "$RAM" --swap 256 \
    --rootfs "$STORAGE:$DISK" --net0 "name=eth0,bridge=$BR,$IPCFG$NET0_TAG" --unprivileged 1 --features nesting=1 \
    --onboot 1 --ostype debian "${TZOPT[@]}" >/dev/null
  unset PW
  pct start "$ID"; ok "Container $ID gestartet"
  info "Warte auf Netzwerk …"
  for i in $(seq 1 60); do pct exec "$ID" -- getent hosts deb.debian.org >/dev/null 2>&1 && break; sleep 2; [ "$i" = 60 ] && fehler "Der Container kommt nicht ins Internet (Bridge, VLAN, Gateway und DNS prüfen). Container $ID bleibt bestehen."; done
  info "Installiere Apache, PHP, Python und den Netzplan (1–3 Minuten) …"
  pct exec "$ID" -- bash -c "$SETUP" || fehler "Die Installation im Container ist fehlgeschlagen. Container $ID bleibt bestehen – in seiner Konsole kannst du nachsehen."
  ADR="${IPADR%/*}"; [ -n "$ADR" ] || ADR=$(pct exec "$ID" -- hostname -I 2>/dev/null | awk '{print $1}')
  pct set "$ID" --description "$(beschreibung "$ADR")" >/dev/null 2>&1 || true
  pct set "$ID" --tags netzplan >/dev/null 2>&1 || true   # in der Proxmox-Liste gleich erkennbar
else
  # Debian-12-Cloud-Image + cloud-init
  SNIP=$(pvesm status -content snippets 2>/dev/null | awk 'NR>1 && $3=="active"{print $1; exit}')
  if [ -z "$SNIP" ]; then
    INH=$(pvesm config local 2>/dev/null | awk '/content/{print $2}'); [ -n "$INH" ] || INH="iso,vztmpl,backup"
    info "Schalte „Snippets“ auf dem Speicher local ein (für die automatische Einrichtung der VM) …"
    pvesm set local --content "$INH,snippets" >/dev/null; SNIP=local
  fi
  SNIPDIR=$(pvesm path "$SNIP:snippets/x" 2>/dev/null | sed 's#/x$##'); [ -n "$SNIPDIR" ] || SNIPDIR=/var/lib/vz/snippets
  mkdir -p "$SNIPDIR"
  IMG=/var/lib/vz/template/cache/debian-12-genericcloud-amd64.qcow2; mkdir -p "$(dirname "$IMG")"
  if [ ! -s "$IMG" ] || [ -n "$(find "$IMG" -mtime +30 2>/dev/null)" ]; then
    info "Lade Debian-12-Image …"; wget -q --show-progress -O "$IMG.tmp" https://cloud.debian.org/images/cloud/bookworm/latest/debian-12-genericcloud-amd64.qcow2 && mv "$IMG.tmp" "$IMG"
  fi
  HASH=$(openssl passwd -6 "$PW"); unset PW
  {
    echo "#cloud-config"
    echo "hostname: $NAME"
    echo "users: [ { name: root, lock_passwd: false, hashed_passwd: '$HASH' } ]"
    echo "ssh_pwauth: false"
    echo "package_update: true"
    echo "packages: [qemu-guest-agent]"
    echo "write_files:"
    echo "  - path: /root/netzplan-setup.sh"
    echo "    permissions: '0700'"
    echo "    content: |"
    printf '%s\n' "$SETUP" | sed 's/^/      /'
    echo "runcmd:"
    echo "  - systemctl enable --now qemu-guest-agent"
    echo "  - bash /root/netzplan-setup.sh > /root/netzplan-setup.log 2>&1 && touch /root/netzplan-fertig"
  } > "$SNIPDIR/netzplan-$ID.yaml"
  chmod 600 "$SNIPDIR/netzplan-$ID.yaml"
  info "Lege VM $ID an …"
  qm create "$ID" --name "$NAME" --cores "$CORES" --memory "$RAM" --net0 "virtio,bridge=$BR$NET0_TAG" --scsihw virtio-scsi-pci \
    --agent 1 --ostype l26 --serial0 socket --vga serial0 --onboot 1 >/dev/null
  qm importdisk "$ID" "$IMG" "$STORAGE" >/dev/null
  VOL=$(qm config "$ID" | awk '/^unused0:/{print $2}')
  qm set "$ID" --scsi0 "$VOL" --boot order=scsi0 --ide2 "$STORAGE:cloudinit" --ipconfig0 "$IPCFG" --cicustom "user=$SNIP:snippets/netzplan-$ID.yaml" >/dev/null
  qm resize "$ID" scsi0 "${DISK}G" >/dev/null
  qm start "$ID"; ok "VM $ID gestartet"
  info "Die VM richtet sich ein (3–6 Minuten) …"
  for i in $(seq 1 120); do
    qm guest exec "$ID" -- test -f /root/netzplan-fertig 2>/dev/null | grep -Eq '"exitcode" *: *0' && break
    sleep 5; [ "$i" = 120 ] && fehler "Die VM ist nach 10 Minuten nicht fertig. VM $ID bleibt bestehen – in ihrer Konsole: cat /root/netzplan-setup.log"
  done
  ADR="${IPADR%/*}"
  [ -n "$ADR" ] || ADR=$(qm guest cmd "$ID" network-get-interfaces 2>/dev/null | python3 -c 'import json,sys
for i in json.load(sys.stdin):
  if i.get("name")=="lo": continue
  for a in i.get("ip-addresses",[]):
    if a.get("ip-address-type")=="ipv4": print(a["ip-address"]); raise SystemExit' 2>/dev/null || true)
  rm -f "$SNIPDIR/netzplan-$ID.yaml"; qm set "$ID" --delete cicustom >/dev/null 2>&1 || true
  qm set "$ID" --description "$(beschreibung "${ADR:-IP-der-VM}")" >/dev/null 2>&1 || true
  qm set "$ID" --tags netzplan >/dev/null 2>&1 || true
fi
trap - ERR

# ---------- Fertig ----------
echo
echo -e " ${GR}${FT}✓ Der Netzplan ist installiert.${NO}"
echo
echo -e "   Im Browser öffnen:   ${FT}http://${ADR:-<IP-Adresse>}/${NO}"
echo
echo "   Dort führt dich der Einrichtungsassistent weiter: Konto anlegen, Netz eintragen, fertig."
echo "   Der Netzwerk-Scan läuft schon (alle 10 Minuten)."
echo
echo "   Konsole: in Proxmox $([ "$ART" = lxc ] && echo "Container" || echo "VM") $ID → „Konsole“, Benutzer root und dein Passwort."
echo "   Updates: im Netzplan unter ⚙ Einstellungen → Version & Update."
echo
