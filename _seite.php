<?php
/**
 * Netzplan – gemeinsamer Seitenrahmen für Anmeldung (anmelden.php) und QR-Bestätigung am Handy (qr.php)
 */
declare(strict_types=1);

/** Logo für den Kopf (oder leer) */
function np_logo_url(): string {
    $plan = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    return (is_array($plan['meta']['logo'] ?? null) && ($plan['meta']['logo']['kopf'] ?? true) !== false && preg_match('~^bilder/([A-Za-z0-9._-]+)$~', (string)($plan['meta']['logo']['src'] ?? ''), $lm)) ? 'bild.php?f=' . rawurlencode($lm[1]) : '';
}
/** $breit: false = schmale Box (Anmeldung), true = breit, 'assi' = Einrichtungsassistent mit Schrittliste (Kopf zeichnet die Seite selbst) */
function np_seite_anfang(string $seitentitel, bool|string $breit = false): void {
    $titel = np_titel();
    $e = fn($x) => htmlspecialchars((string)$x, ENT_QUOTES, 'UTF-8');
    $plan = json_decode((string)@file_get_contents(__DIR__ . '/netzplan.json'), true);
    $akzent = is_string($plan['meta']['accent'] ?? null) && preg_match('/^#[0-9a-f]{6}$/i', $plan['meta']['accent']) ? $plan['meta']['accent'] : '#2f6fd6';
    $logo = np_logo_url();
?><!DOCTYPE html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title><?= $e($seitentitel) ?> – <?= $e($titel) ?></title>
<?php $fav = np_favicon(); ?><link rel="icon" <?= $fav ? 'href="' . $e($fav) . '"' : 'type="image/svg+xml" href="netzplan-icon.svg"' ?>>
<script>try{var t=localStorage.getItem("netzplan-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}</script>
<style>
*{-webkit-tap-highlight-color:transparent}:root{accent-color:var(--accent)}@media (hover:none){button:active,a.btn:active{filter:brightness(.92)}}
:root{--bg:#f5f5f2;--panel:#fff;--line:#e2e1dc;--text:#1f1f1d;--muted:#6b6a65;--accent:<?= $e($akzent) ?>;--danger:#d64545;--ok:#1f9d55;color-scheme:light}
:root[data-theme=dark]{--bg:#161615;--panel:#1f1f1e;--line:#34342f;--text:#ecebe6;--muted:#9c9b95;color-scheme:dark}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]){--bg:#161615;--panel:#1f1f1e;--line:#34342f;--text:#ecebe6;--muted:#9c9b95;color-scheme:dark}}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:var(--bg);color:var(--text)}
body{display:flex;align-items:center;justify-content:center;min-height:100vh;padding:20px}
.box{width:min(400px,100%);background:var(--panel);border:1px solid var(--line);border-radius:16px;padding:28px 28px 24px;box-shadow:0 10px 40px rgba(0,0,0,.12)}
.kopf{display:flex;align-items:center;gap:10px;margin:0 0 18px}
.kopf .strich{width:5px;height:22px;border-radius:3px;background:var(--accent)}
.kopf img{height:28px;max-width:120px;object-fit:contain}
.kopf b{font-size:18px}
h1{font-size:17px;margin:0 0 4px}
p.sub{color:var(--muted);margin:0 0 16px;font-size:13.5px}
label{display:block;font-size:13px;color:var(--muted);margin:12px 0 4px}
input[type=text],input[type=password]{width:100%;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:9px 11px}
input:focus{outline:2px solid var(--accent);outline-offset:-1px}
input.code{font:600 22px/1 ui-monospace,Consolas,monospace;letter-spacing:6px;text-align:center}
.check{display:flex;align-items:center;gap:8px;color:var(--text);font-size:14px;margin-top:14px}
.check input{width:auto;margin:0}
button{font:inherit;cursor:pointer;border-radius:9px;padding:9px 14px;border:1px solid var(--line);background:var(--panel);color:var(--text)}
button.primary{width:100%;margin-top:18px;background:var(--accent);border-color:var(--accent);color:#fff;font-weight:600}
button.link{border:0;background:none;padding:0;color:var(--muted);font-size:13px;text-decoration:underline}
.fehler{background:color-mix(in srgb,var(--danger) 14%,transparent);border:1px solid color-mix(in srgb,var(--danger) 50%,transparent);border-radius:8px;padding:8px 11px;margin:0 0 12px;font-size:14px}
.hinweis{background:color-mix(in srgb,var(--ok) 14%,transparent);border:1px solid color-mix(in srgb,var(--ok) 45%,transparent);border-radius:8px;padding:8px 11px;margin:0 0 12px;font-size:14px}
.qr{display:flex;justify-content:center;margin:6px 0 10px}.qr>*{background:#fff;padding:10px;border-radius:10px}
.secret{font:600 14px/1.4 ui-monospace,Consolas,monospace;letter-spacing:1px;text-align:center;word-break:break-all;background:var(--bg);border:1px dashed var(--line);border-radius:8px;padding:8px;user-select:all}
ol{padding-left:20px;margin:0 0 6px;font-size:14px}ol li{margin:3px 0}
.oder{display:flex;align-items:center;gap:10px;color:var(--muted);font-size:12.5px;margin:16px 0 12px}.oder::before,.oder::after{content:"";flex:1;height:1px;background:var(--line)}
button.pkhaupt{margin-top:4px;font-size:16px;padding:12px 14px}
.pwweg{margin-top:16px;border-top:1px solid var(--line);padding-top:12px}.pwweg>summary{cursor:pointer;color:var(--muted);font-size:13.5px}.pwweg[open]>summary{margin-bottom:4px}
#pwPlatz form button[type=submit]{width:100%;margin-top:18px}
#pkFehler{margin-top:10px}
.regeln{list-style:none;padding:0;margin:6px 0 0;font-size:12.5px;color:var(--muted);display:grid;grid-template-columns:1fr 1fr;gap:1px 10px}.regeln li::before{content:"○ ";}.regeln li.ok{color:var(--ok)}.regeln li.ok::before{content:"✓ "}.regeln li.breit{grid-column:1/-1}
.pwbox{display:flex;gap:6px}.pwbox input{flex:1;min-width:0}.pweye{flex:none;width:42px;padding:0;font-size:16px}.pweye.an{background:color-mix(in srgb,var(--accent) 16%,var(--panel));border-color:var(--accent)}
.fuss{display:flex;justify-content:space-between;align-items:center;margin-top:16px;gap:10px}
/* breite Seite (Einrichtungsassistent) */
.box.breit{width:min(640px,100%)}
.schritte{display:flex;gap:4px;margin:0 0 18px}.schritte span{flex:1;height:4px;border-radius:2px;background:var(--line)}.schritte span.ja{background:var(--accent)}
.schrittname{font-size:12px;color:var(--muted);margin:-10px 0 14px}
select,textarea{width:100%;font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:9px 11px}
textarea{resize:vertical;min-height:70px}
.zeile{display:flex;gap:10px}.zeile>div{flex:1;min-width:0}
.pruef{list-style:none;padding:0;margin:0 0 14px}.pruef li{display:flex;gap:10px;padding:8px 0;border-top:1px solid var(--line);font-size:14px}.pruef li:first-child{border-top:0}
.pruef .z{flex:none;width:20px;text-align:center;font-weight:700}.pruef .ok .z{color:var(--ok)}.pruef .warn .z{color:#d98a00}.pruef .nein .z{color:var(--danger)}
.pruef small{display:block;color:var(--muted);font-size:12.5px}
pre.befehl{background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px 12px;font:13px/1.45 ui-monospace,Consolas,monospace;white-space:pre-wrap;word-break:break-all;user-select:all;margin:6px 0 12px}
.knoepfe{display:flex;gap:10px;margin-top:18px}.knoepfe button{flex:1;margin-top:0}.knoepfe button.primary{width:auto}
.wahl{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:6px 0 4px}.wahl label{margin:0;display:block;border:1px solid var(--line);border-radius:10px;padding:12px;cursor:pointer;color:var(--text)}
.wahl label:has(input:checked){border-color:var(--accent);box-shadow:0 0 0 1px var(--accent)}.wahl input{width:auto;margin:0 6px 0 0}.wahl small{display:block;color:var(--muted);margin-top:4px}
.farben{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0}.farben label{margin:0;width:30px;height:30px;border-radius:50%;cursor:pointer;border:2px solid transparent;display:block}
.farben input{display:none}.farben label:has(input:checked){border-color:var(--text);box-shadow:0 0 0 2px var(--panel) inset}
.status{border:1px solid var(--line);border-radius:10px;padding:10px 12px;margin:10px 0;font-size:14px}.status.ok{border-color:color-mix(in srgb,var(--ok) 50%,transparent);background:color-mix(in srgb,var(--ok) 10%,transparent)}
.mehr{display:grid;gap:8px;margin:10px 0}.mehr button{display:block;width:100%;text-align:left;border-radius:10px;padding:10px 12px}.mehr button:hover{border-color:var(--accent)}.mehr button small{display:block;color:var(--muted);font-size:13px;margin-top:2px}
details.tipp{margin:8px 0;font-size:13.5px}details.tipp summary{cursor:pointer;color:var(--muted)}
/* Einrichtungsassistent */
.box.assi{width:min(900px,100%);padding:0;display:grid;grid-template-columns:230px 1fr;align-self:flex-start;margin:4vh 0}
.schrittliste{border-right:1px solid var(--line);padding:24px 14px 24px 18px;background:color-mix(in srgb,var(--bg) 55%,var(--panel));border-radius:16px 0 0 16px}
.schrittliste .kopf{margin:0 0 22px 6px}
.schrittliste ol{list-style:none;margin:0;padding:0}
.schrittliste li>*{display:flex;align-items:center;gap:10px;width:100%;padding:7px 8px;border:0;border-radius:9px;background:none;text-align:left;font-size:14px;color:var(--muted)}
.schrittliste li button{cursor:pointer}.schrittliste li button:hover{background:color-mix(in srgb,var(--accent) 8%,transparent);color:var(--text)}
.schrittliste .nr{flex:none;width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:700;border:1.5px solid var(--line);background:var(--panel)}
.schrittliste .nm small{display:block;font-size:11px;color:var(--muted);font-weight:400}
.schrittliste li.fertig .nr{background:var(--accent);border-color:var(--accent);color:#fff}.schrittliste li.fertig{color:var(--text)}
.schrittliste li.jetzt>*{background:color-mix(in srgb,var(--accent) 12%,transparent);color:var(--text);font-weight:600}.schrittliste li.jetzt .nr{border-color:var(--accent);color:var(--accent)}
.assi .seite{padding:28px 32px 26px;min-width:0}
.assi .schrittname{margin:0 0 6px}
.assi h1{font-size:21px;margin:0 0 6px}
.assi p.sub{font-size:14px}
.nurklein{display:none}
.karte{border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin:12px 0;background:var(--panel)}
.kartekopf{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 6px}.kartekopf b{font-size:14.5px}
.tag{font-size:12px;border-radius:20px;padding:2px 9px;border:1px solid var(--line);color:var(--muted);white-space:nowrap}
.tag.ok{color:var(--ok);border-color:color-mix(in srgb,var(--ok) 45%,transparent);background:color-mix(in srgb,var(--ok) 9%,transparent)}
.tag.warn{color:#b97700;border-color:color-mix(in srgb,#d98a00 45%,transparent)}.tag.nein{color:var(--danger);border-color:color-mix(in srgb,var(--danger) 45%,transparent)}
.karte .pruef{margin:0}.pruef .leer .z{color:var(--muted)}
.opt{font-size:12px;color:var(--muted);font-weight:400}
.mono{font-family:ui-monospace,Consolas,monospace}
p.sub.klein{font-size:12.5px;margin:6px 0 0}
.zeile.mitte{align-items:center;flex-wrap:wrap;gap:8px;margin-top:10px}.zeile.mitte>*{flex:none}.zeile.mitte .check{margin:0}
.knoepfe.links{justify-content:flex-start}.knoepfe.links button{flex:none}
.knoepfe button.gross{padding:12px 16px;font-size:15.5px}
button.klein{padding:5px 10px;font-size:13px}
button.link{width:auto}
.zwei{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.wahlkarte{display:flex;flex-direction:column;margin:12px 0 0}.wahlkarte .ico{font-size:22px;color:var(--accent);line-height:1}.wahlkarte b{margin:6px 0 2px}.wahlkarte p.sub{flex:1;margin:0 0 10px;font-size:13px}.wahlkarte button.primary{margin-top:auto}
.ablage{display:block;margin:0 0 10px;border:1.5px dashed var(--line);border-radius:10px;padding:14px 10px;text-align:center;cursor:pointer;color:var(--text);font-size:13.5px}
.ablage:hover,.ablage.ueber{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 7%,transparent)}.ablage.voll{border-style:solid;border-color:var(--accent)}
.ablage input{position:absolute;width:1px;height:1px;opacity:0}.ablage u{color:var(--accent);text-decoration:none;font-weight:600}.ablage .ab2{display:block;font-size:11.5px;color:var(--muted);margin-top:4px}.ablage b{word-break:break-all}
.farben label.eigene{width:auto;height:30px;border-radius:15px;padding:0 12px 0 4px;display:flex;align-items:center;gap:7px;border:1px dashed var(--muted);font-size:13px;color:var(--text);font-weight:500}
.farben label.eigene:hover{border-style:solid}
.ekpunkt{width:22px;height:22px;border-radius:50%;flex:none;background:conic-gradient(#f44,#fd3,#4c4,#3cf,#46f,#c4f,#f44)}
:root{--chip:color-mix(in srgb,var(--text) 8%,transparent)}
.cpop input{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--line);border-radius:7px}.cpop .cp-btns button{padding:6px 12px}.cpop .cp-btns button.primary{width:auto;margin:0}
.farben label.eigene:has(input[type=radio]:checked){border:2px solid var(--text)}
.vorschau{display:flex;align-items:center;gap:10px;margin-top:16px;border:1px solid var(--line);border-radius:10px;padding:10px 12px;background:var(--bg)}
.vorschau .vk{width:5px;height:22px;border-radius:3px;background:var(--accent)}.vorschau div{flex:1}.vorschau small{display:block;color:var(--muted);font-size:12px}
.vorschau .vb{background:var(--accent);color:#fff;border-radius:8px;padding:5px 12px;font-size:13px;font-weight:600}
.anleitung{padding-left:20px;margin:0}.anleitung li{margin:6px 0}
.hinweisbox{border:1px solid #d97706;background:color-mix(in srgb,#d97706 12%,transparent);border-radius:8px;padding:8px 10px;margin:8px 0 2px;font-size:13.5px}
.befehlzeile{display:flex;gap:8px;align-items:flex-start;margin:6px 0;background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 8px 8px 12px}
.befehlzeile code{flex:1;font:13px/1.45 ui-monospace,Consolas,monospace;word-break:break-all;white-space:pre-wrap;padding-top:4px}.befehlzeile button{flex:none;padding:4px 10px;font-size:12.5px}
.status.warte::before{content:"";display:inline-block;width:10px;height:10px;margin-right:8px;border-radius:50%;border:2px solid var(--accent);border-right-color:transparent;animation:dreh 1s linear infinite;vertical-align:-1px}
@keyframes dreh{to{transform:rotate(360deg)}}
.status.nein{border-color:color-mix(in srgb,var(--danger) 50%,transparent);background:color-mix(in srgb,var(--danger) 9%,transparent)}
.wahl.drei{grid-template-columns:repeat(3,1fr);margin-bottom:6px}.wahl label b{display:block}.wahl input[type=radio]{position:absolute;opacity:0}.wahl label{position:relative}
.quellen{list-style:none;margin:0;padding:0}.quellen li{display:flex;align-items:center;gap:10px;padding:8px 0;border-top:1px solid var(--line)}.quellen li:first-child{border-top:0}.quellen li>div{flex:1;min-width:0}.quellen small{display:block;color:var(--muted);font-size:12.5px}.quellen form{margin:0}
.infobox{margin-top:12px;border:1px solid var(--line);border-left:3px solid var(--accent);border-radius:8px;padding:10px 12px;font-size:13.5px}
button.google{font-weight:600}
.bestaetigen{border-color:var(--accent)}.bestaetigen p.sub{margin:4px 0 10px}.bestaetigen button.primary{margin-top:0}
.codezeile{display:flex;gap:8px;margin-top:10px}.codezeile input{flex:1;font:600 16px ui-monospace,Consolas,monospace;letter-spacing:3px}
.fertigkopf{text-align:center;margin:6px 0 8px}.fertigkopf .haken{width:56px;height:56px;border-radius:50%;margin:0 auto 12px;display:grid;place-items:center;font-size:28px;color:#fff;background:var(--accent)}
.zusammen li{padding:7px 0}
.tipps{display:grid;grid-template-columns:1fr 1fr;gap:14px}.tipps small{display:block;color:var(--muted);font-size:12.5px;margin-top:2px}
[hidden]{display:none!important}
input[type=checkbox],input[type=radio]{accent-color:var(--accent)}
@media (max-width:760px){
  .box.assi{grid-template-columns:1fr;margin:0}.schrittliste{display:none}.nurklein{display:flex}.assi .seite{padding:22px 18px}
  .zwei,.tipps,.wahl.drei{grid-template-columns:1fr}.zeile{flex-wrap:wrap}.zeile>div{flex:1 1 100%}
}
</style>
</head>
<body>
<?php if ($breit === 'assi'): ?><div class="box assi">
<?php else: ?><div class="box<?= $breit ? ' breit' : '' ?>">
  <div class="kopf"><?= $logo ? '<img src="' . $e($logo) . '" alt="">' : '<span class="strich"></span>' ?><b><?= $e($titel) ?></b></div>
<?php endif;
}
function np_seite_ende(): void { echo "</div>\n</body>\n</html>\n"; }
