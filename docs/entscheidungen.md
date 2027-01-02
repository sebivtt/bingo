# Entscheidungen

Was hier steht, ist entschieden. Neue Einträge kommen mit Datum unten dazu; bestehende werden nie geändert. Ersetzt ein Eintrag einen älteren, nennt er ihn.

## Geltende Grundsätze

- Plattform, Anmeldung, Betrieb: 03.12.2026, Punkte 1–4 und „Technik“.
- Arbeitsregeln: 03.12.2026, „Arbeitsweise“, und 22.12.2026, „Die KI leitet das Projekt“.
- Hosting, Datenbanken, Veröffentlichen: 03.12.2026, „Betrieb (#2, #21)“.

## 2026-12-03 Vorklärung des Projekts

Vorklärung mit Sebastian nach dem Skill `grill-me`, für das ganze Projekt statt für ein einzelnes Issue, weil das Repo noch leer war. Ergebnis: `docs/anforderungen.md`.

### Protokoll

| Nr. | Frage | Antwort |
|---|---|---|
| 1 | Bis wann muss eine erste Version laufen? | Urlaub beginnt 05.03.2027; fertig spätestens zwei Wochen vorher, also 19.02.2027. |
| 2 | Native iOS-App oder Web-App? | 99 € im Jahr für das Apple-Entwicklerkonto sind zu viel für ein Spaßprojekt. **Erst Web-App (PWA), später vielleicht nativ.** |
| 3 | Anmeldung? | Link per Mail. Ein eigener Keycloak wäre zu viel Betrieb; den des Verbands für ein privates Spiel zu nutzen, kommt nicht in Frage. |
| 4 | Wo läuft die App? | Darf etwas kosten (siehe 5). |
| 5 | Wie viel? | Kostenlose Dienste; nur im Urlaubsmonat bei Bedarf die bezahlte Stufe (rund 25 $). |
| 6 | Spielmodus? | Jeder hat ein eigenes Brett. Gemeinsames Brett und Teams als spätere Ausbaustufen. |
| 7 | Gewinnen? | Erste volle Reihe gewinnt, danach weiterspielen mit Rangliste. Wählbare Gewinnregel später. |
| 8 | Spielende? | Optionales Enddatum, Ersteller kann jederzeit beenden; Rangliste: Bingos, erledigte Felder, wer schneller war. |
| 9 | Größen? | 3×3 bis 7×7. |
| 10 | Freifeld? | Zuschaltbar bei ungerader Größe, Standard aus. |
| 11 | Anordnung? | Zufällig je Mitspieler, abschaltbar. |
| 12 | Wo wird der Nachweis eingestellt? | Je Feld, mit Voreinstellung fürs Brett. |
| 13 | Bestätigung durch Mitspieler? | Ein beliebiger anderer Mitspieler reicht; nach Ablehnung ist das Feld wieder offen. |
| 14 | Zählen Foto und Video sofort? | Ja, sofort; Verlauf für alle Mitspieler. |
| 15 | Anfechten (Nachfrage zu 14)? | Nice-to-have, später. |
| 16 | Videolänge und Aufbewahrung? | Höchstens 30 s, verkleinert; Löschung 30 Tage nach Spielende, vorher herunterladbar. |
| 17 | Einladen? | Link teilen; Ersteller kann Mitspieler entfernen und den Link erneuern. |
| 18 | Ersteller? | Spielt mit; nach dem Start nur noch Textkorrekturen; Brett als Vorlage kopierbar. |
| 19 | Ohne Netz, Benachrichtigungen? | Offline-Zwischenspeicher in der ersten Version; Benachrichtigungen, wenn Zeit bleibt. |
| 20 | Arbeitsregeln? | Schlanke Fassung der Regeln aus `sebivtt/dpv-participant-management` (unten). |

Von der KI ergänzt und von Sebastian mit der Zusammenfassung bestätigt: Anzeigename beim ersten Anmelden, Mail-Adresse nur für die Person selbst sichtbar; eigener Mailversand für die Anmelde-Links; bei 30-Sekunden-Videos wird der kostenlose Speicher eher knapp.

### Technik

Technische Entscheidungen der KI, begründet. Mengen und Grenzen der Dienste sind der Stand vom Dezember 2026 und werden beim Einrichten nachgeprüft.

1. **Web-App als PWA** mit React, TypeScript und Vite. Verbreitet und gut gepflegt, und die KI kann es gut testen. Ein Service Worker (ein Hintergrundteil der Web-App) macht sie installierbar und offline nutzbar.
2. **Supabase** für Anmeldung (Mail-Link), Datenbank (Postgres) und Speicher für Beweise, Region EU. Kostenlose Stufe: rund 1 GB Speicher, 50 MB je Datei, und das Projekt schläft nach einer Woche ohne Nutzung ein. **Rechte prüft die Datenbank selbst** (Row Level Security), weil die App direkt mit der Datenbank spricht; eine Prüfung nur in der Oberfläche wäre umgehbar.
3. **Mailversand über einen eigenen Dienst** (SMTP), weil der eingebaute Versand von Supabase nur sehr wenige Mails erlaubt. Welcher Dienst, klärt das Issue zum Betrieb.
4. **Hosting der Seite** bei einem kostenlosen Anbieter mit Vorschau-Adresse je Zweig (z. B. Cloudflare Pages). Welcher genau, klärt das Issue zum Betrieb.
5. **Tests:** Vitest für Spielregeln (Bingo, Rangliste), Tests gegen eine lokale Supabase für die Zugriffsregeln, Playwright mit WebKit in iPhone-Größe für Rauchtests.
6. **Videos** werden in der App mit begrenzter Auflösung und Datenrate aufgenommen, damit sie klein bleiben; das Verkleinern fertiger Videos im Browser ist auf dem iPhone schwer und unsicher. Ob und wie Videos aus der Fotomediathek gehen, klärt das Issue dazu.
7. **Ohne Netz:** Beweise warten in einer Warteschlange auf dem Handy. Safari auf dem iPhone lädt nicht im Hintergrund hoch; das Hochladen läuft, sobald die App wieder offen ist und Netz hat. Das klärt das Issue dazu mit Sebastian.

### Arbeitsweise

Übernommen aus `sebivtt/dpv-participant-management`, verschlankt: Zusammenarbeit mit Sebastian, „Ein Ort je Angabe“, Issues nach Vorlage (`issue-anlegen`), Klärung mit `grill-me` und Label `geklärt`, Szenarien vor Tests, ein Issue = ein Pull Request mit verständlicher Beschreibung, eine unabhängige Prüfung, die Sperren (kein Push auf `main`, kein Übernehmen durch die KI) und die Vorschau.

Bewusst weggelassen: Phasen und Steuerungssession (stattdessen der Meilenstein „Skiurlaub 2027“), Rechtematrix-Kennungen (stattdessen Tests je Zugriffsregel), Zielbild-Pflicht, Leistungstest, externes Review, die Prüfung „PR-Angaben“.

## 2026-12-03 Technisches Grundgerüst (#1)

Technische Entscheidungen der KI beim Grundgerüst, ergänzend zu 2026-12-03, „Technik“.

1. **TypeScript 6 statt 7:** Der Linter (typescript-eslint) unterstützt TypeScript 7 noch nicht. Wechsel, sobald er es tut.
2. **Service Worker von Hand** (`public/sw.js`) statt eines Zusatzpakets: Für „installierbar“ reichen wenige Zeilen. Den Zwischenspeicher für das Arbeiten ohne Netz plant #11; ob dafür ein Paket sinnvoll ist, entscheidet sich dort.
3. **Symbole aus einer Vorlage:** `public/icon.svg` ist die einzige Zeichnung; die PNG-Größen erzeugt `npm run icons` mit dem WebKit aus Playwright, ohne zusätzliches Grafikpaket.
4. **Prüfung der Zugriffsregeln** über einen Test, der in der lokalen Datenbank jede Tabelle im Schema `public` ohne eingeschaltete Row Level Security meldet. Die Datenbank-Schnittstelle der App erreicht `public` und `graphql_public`; im zweiten liegt nur der GraphQL-Zugang von Supabase, und unsere Migrationen dürfen dort keine Tabellen anlegen. Views prüft der Test nicht; wer eine View anlegt, regelt ihre Rechte im selben Pull Request.
5. **Lokale Supabase ohne Nebendienste** (`npm run db:start`): Verwaltungsoberfläche, Bildverkleinerung, Edge Functions, Protokolle und Mail-Postfach bleiben aus, damit Start und Prüfungen schneller laufen. Ein Issue, das einen davon braucht, schaltet ihn zu.

## 2026-12-03 Betrieb (#2, #21)

Klärung des Betriebs mit Sebastian im Sammel-Issue #2 (Protokoll dort, Kurzform nach `grill-me`); umgesetzt in #21. Ergänzt 2026-12-03, „Technik“, Nr. 3 und 4, die das Issue zum Betrieb offen gelassen hatten. Wo was läuft: `docs/betrieb.md`.

### Von Sebastian entschieden

1. **Hosting bei Cloudflare:** kostenlos, kaum Grenzen, Vorschau je Pull Request (F2).
2. **Eigene Internet-Adresse** statt einer kostenlosen Adresse des Hosters: `scpisteundprosecco.de` für den „Ski Club Piste&Prosecco“, gekauft bei INWX am 03.12.2026, verwaltet kostenlos bei Cloudflare; Bingo unter `bingo.scpisteundprosecco.de`, die Hauptadresse bleibt für die Vereinsseite (#24) frei (F3–F5).
3. **Datenbankänderungen automatisch:** beim Pull Request in die Testdatenbank, beim Übernehmen in die echte Datenbank, danach die App; im Urlaub eine Ruhephase, in der nur Fehlerbehebungen übernommen werden (F6).
4. **Datensicherung** nächtlich, ohne Fotos und Videos, nicht öffentlich bei Cloudflare, Löschung nach 30 Tagen; umgesetzt in #23 (F7).
5. **NFA-02** angepasst: Die eigene Adresse kostet ca. 5–7 € im Jahr (Zustimmung 03.12.2026).

### Von der KI entschieden (technisch)

1. **Mailversand über Resend**, Absender `Bingo <bingo@scpisteundprosecco.de>`; umgesetzt in #22.
2. **Cloudflare Workers mit statischen Dateien statt Cloudflare Pages:** Cloudflare richtet seine Anleitungen für neue Projekte auf Workers aus und führt Umzüge von Pages dorthin. Die App ist eine reine Sammlung von Dateien; der Worker liefert sie aus, ohne eigenes Programm (`wrangler.jsonc`).
3. **Vorschau über eine Version mit Vorschau-Namen** (`wrangler versions upload --preview-alias pr-<nummer>`) statt der neueren „Worker Previews“: Diese sind im Dezember 2026 noch im offenen Test (Beta). Wechsel, sobald sie fertig sind.
4. **Hochladen und Veröffentlichen aus GitHub** statt Cloudflares eigener Anbindung an GitHub: So läuft die Datenbankänderung sicher vor der App, und veröffentlicht wird nur ein Stand mit grünen Prüfungen.
5. **Zwei Umgebungen bei GitHub** (`preview`, `production`); `production` nur für `main`. Die Datenbankänderungen laufen über die Verbindungsadresse der jeweiligen Datenbank statt über einen persönlichen Supabase-Zugangsschlüssel, denn der würde für beide Projekte gelten. So kann eine Vorschau die echte Datenbank technisch nicht erreichen. Ebenso zwei Cloudflare-Tokens: der für Vorschauen ohne Rechte an der Adresse `scpisteundprosecco.de` (nach der unabhängigen Prüfung von #21).
6. **Datenbank zuerst, dann App:** Scheitert das Veröffentlichen dazwischen, läuft die alte App mit der neuen Datenbank. Jede Migration muss deshalb auch mit der bisherigen App funktionieren (z. B. Spalte erst hinzufügen, erst später entfernen). Eine schon hochgeladene Migration wird auch in einem offenen Pull Request nicht mehr geändert, sondern durch eine neue ergänzt, weil die Testdatenbank sie sonst nicht neu einspielt.
7. **Zwei Supabase-Organisationen** (`SCPP`, `SCPP Test`): Die bezahlte Stufe gilt je Organisation; so kostet sie im Urlaub nur für die echte Datenbank.
8. **Neues Paket `wrangler`** (Werkzeug von Cloudflare zum Hochladen, MIT/Apache-2.0, von Cloudflare gepflegt), fest in `package-lock.json`, damit GitHub und die KI dieselbe Fassung nutzen. Es bringt über `miniflare` eine Fassung von `ws` mit bekannter Sicherheitslücke mit; `overrides` in `package.json` hebt `ws` auf die behobene Fassung 8.23.0. Entfernen, sobald `wrangler` selbst eine behobene Fassung mitbringt.

## 2026-12-04 Mailversand (#22)

Umsetzung von 2026-12-03, „Betrieb“, „Von der KI entschieden“, Nr. 1. Einrichten, Grenzen und Einstellungen: `docs/betrieb.md`.

### Von Sebastian entschieden

1. **Resend trotz Protokoll in den USA:** Resend verschickt aus Irland, speichert die Liste der verschickten Mails mit den Empfänger-Adressen aber 30 Tage in den USA. Sebastian nimmt das für NFA-03 hin; Spieldaten und Beweise bleiben in Frankfurt (Frage im Chat vom 04.12.2026, Antwort im Issue #22). Die Alternative Brevo (Daten in der EU) wäre aufwendiger einzurichten gewesen.

### Von der KI entschieden (technisch)

1. **Region Irland** bei Resend, damit die Mails möglichst aus der EU abgehen. Ob jede Mail tatsächlich von dort verschickt wird, ist nicht nachgeprüft (die Absenderprüfung von Resend nennt auch Adressen in den USA); da Sebastian das Protokoll in den USA ohnehin hingenommen hat, ändert das nichts an seiner Entscheidung.
2. **Ein Resend-Konto für beide Supabase-Projekte, aber zwei Schlüssel** (`bingo`, `bingo-test`), die nur Mails von `scpisteundprosecco.de` verschicken dürfen. So lässt sich der Testschlüssel austauschen, ohne die echte App zu berühren, und ein verlorener Schlüssel kann nichts anderes.
3. **Absender auf der Hauptadresse** `bingo@scpisteundprosecco.de`; Resend nutzt dafür nur `send.scpisteundprosecco.de` und `resend._domainkey`, die Hauptadresse bleibt für ein Vereinspostfach (#24) frei.
4. **DMARC mit `p=none`:** Viele Postfächer, auch iCloud, stufen Mails ohne DMARC-Eintrag eher als Spam ein; `p=none` lässt dabei nichts abweisen, solange nur Resend für die Adresse verschickt.
5. **Mail-Einstellungen von Hand in Supabase statt im Repo:** GitHub hat bewusst keinen Supabase-Zugangsschlüssel (2026-12-03, „Betrieb“, KI Nr. 5) und kann die Einstellungen deshalb nicht übertragen. Die Werte stehen in `docs/betrieb.md`, Schritt D6.

## 2026-12-04 Aktuelle Bausteine der Abläufe (#29)

GitHub kündigt Node.js 20 für die Bausteine der Abläufe ab (Hintergrund im Issue #29). Prüfen tut das `tests/unit/ablaeufe.test.ts`.

### Von der KI entschieden (technisch)

1. **Neueste Hauptfassungen** statt der jeweils ersten mit Node.js 24: `actions/checkout`, `actions/setup-node` und `actions/upload-artifact` v7, `cloudflare/wrangler-action` v4.1.3. So rückt die nächste Abkündigung möglichst weit hinter den Urlaub. Die Sprünge ändern für diese Abläufe nichts: `checkout` v7 verweigert nur noch fremden Code aus Pull Requests anderer Kopien des Repos, und `wrangler-action` v4 nutzt wie bisher das `wrangler` aus `package-lock.json`.
2. **Bausteine, die Zugangsschlüssel bekommen, über die volle Commit-Kennung festgelegt,** Bausteine von GitHub selbst über die Hauptfassung (`@v7`). Eine Kennung kann niemand nachträglich auf anderen Code umbiegen; das zählt, wo ein Baustein den Cloudflare-Token sieht. Bausteine von GitHub selbst kommen vom selben Anbieter, dem wir mit Rechnern und Schlüsselverwaltung ohnehin vertrauen; über die Hauptfassung bekommen sie Sicherheitskorrekturen ohne eigenes Zutun. Bisher stand diese Regel nur als Kommentar in den Abläufen.
3. **Jeder neue Baustein muss im Test eingetragen werden,** mit der ersten Hauptfassung für Node.js 24. So prüft jemand bewusst, womit er läuft.

## 2026-12-04 Anmeldung (#3)

Umsetzung von ANM-01 und ANM-02 nach der Klärung im Issue #3 (Protokoll und Szenarien dort). Einstellungen im Betrieb: `docs/betrieb.md`, Schritt D8.

### Von der KI entschieden (technisch)

1. **Neues Paket `@supabase/supabase-js`** (MIT, von Supabase gepflegt): der offizielle Zugang zu Anmeldung und Datenbank. Selbst geschrieben wäre vor allem das sichere Erneuern der Anmeldung im Hintergrund fehleranfällig.
2. **Eigener Link in der Mail** (`…/?token_hash=…`), den die App selbst auswertet, statt des Standard-Links von Supabase. Der Standard-Link funktioniert nur im Browser, in dem der Code angefordert wurde; S3 verlangt aber, dass Carla auf dem Mac den Link tippt, auch wenn sie den Code auf dem Handy angefordert hat. Außerdem verbraucht so kein Programm, das Links in Mails vorab öffnet, den Link: Er wird erst im Browser eingelöst. Code und Link sind derselbe Einmal-Schlüssel; wer einen benutzt, hat beide verbraucht.
3. **Anzeigename in einer eigenen Tabelle `profiles`**, nicht bei der Anmeldung von Supabase: Die Mail-Adresse bleibt dort, wo die Datenbank-Schnittstelle nicht hinkommt; jede Person liest, legt an und ändert nur ihre eigene Zeile. Löschen geht nur mit dem ganzen Konto. Wer Namen von Mitspielern sehen darf, legen #4 und #5 fest.
4. **Namensregel in der App genau, in der Datenbank grob:** Die App zählt Zeichen so, wie man sie sieht (ein Emoji ist eines), die Datenbank kann das nicht. Sie verlangt deshalb nur 2 bis 80 Zeichen ohne Leerzeichen am Rand. Wer die App umgeht, kann also einen längeren Namen speichern, aber nichts Fremdes sehen oder ändern.
5. **Abmelden nur auf diesem Gerät** (F2); die Anmeldung liegt im Speicher des Geräts und wird im Hintergrund erneuert, solange man sich nicht abmeldet. Apps auf dem Home-Bildschirm behalten diesen Speicher auch nach längerer Pause.
6. **Angefangene Anmeldung im Speicher des Geräts** (Adresse und Zeitpunkt des letzten Codes): Das iPhone lädt eine App vom Home-Bildschirm beim Wechsel in die Mail-App manchmal neu; ohne Speicher stünde man dann wieder vor dem Mail-Feld, und die Sperre von 60 Sekunden wäre vergessen.
7. **Zwei Meldungen mehr als im Issue:** „Gerade wurde schon ein Code verschickt. Versuch es in einer Minute noch einmal.“, wenn Supabase eine zweite Mail innerhalb einer Minute ablehnt (z. B. von einem zweiten Gerät), und „Das hat nicht geklappt. Versuch es gleich noch einmal.“ für alle übrigen Fehler. Wortlaut zur Freigabe in der Vorschau.
8. **Test-Postfach der lokalen Supabase eingeschaltet** (Mailpit, `npm run db:start`), abweichend von 2026-12-03, „Technisches Grundgerüst“, Nr. 5: Ohne Postfach scheitert lokal das Verschicken des Codes, und die Rauchtests lesen Code und Link aus der echten Mail. Lokal sind bis zu 1.000 Mails pro Stunde erlaubt, damit die Tests nicht an die Grenze stoßen.
9. **Schlüssel der lokalen Supabase für Tests aus `supabase status`**, nicht fest im Repo: Auch die lokalen Standardschlüssel gehören nicht in den Code (`CONTRIBUTING.md`, Abschnitt 4), und die Tests brechen ab, wenn die Adresse nicht lokal ist.
10. **Adresse der Datenbank beim Bauen prüfen** (Fund aus der Vorschau): Stand in `VITE_SUPABASE_URL` die Adresse mit `/rest/v1`, baute GitHub die App trotzdem, und erst die Anmeldung scheiterte. Jetzt bricht das Bauen mit einer Meldung ab, die auf `docs/betrieb.md`, Schritt B5, verweist. Unter der allgemeinen Fehlermeldung der App steht zusätzlich ein kurzer technischer Hinweis (z. B. „404“), damit ein Fehler ohne Suche im Protokoll gemeldet werden kann.
11. **Rechte an Tabellen immer ausdrücklich vergeben** (Fund aus der Vorschau): Die Supabase-Projekte online geben neuen Tabellen keine Rechte von selbst, die lokale tat es bisher. Die erste Migration hatte deshalb lokal funktioniert, online aber nicht (Fehler 42501). Die lokale Supabase ist jetzt gleich eingestellt (`auto_expose_new_tables: false`), damit die Rechte-Tests so etwas künftig selbst finden.

## 2026-12-04 Datenschutz und Impressum (#26)

Impressum und Datenschutzerklärung stehen nur auf der Vereinsseite (`https://scpisteundprosecco.de/impressum` und `/datenschutz`) und gelten auch für Bingo; die Datenschutzerklärung dort hat einen eigenen Abschnitt „Bingo“. Entschieden in `sebivtt/scpp-homepage`, `docs/entscheidungen.md`, 04.12.2026, Nr. 5 und 5a; umgesetzt in `sebivtt/scpp-homepage#3`. Bingo verlinkt nur dorthin (Klärung im Issue #26).

Folge für dieses Repo: Ändert eine Entscheidung hier, welche Daten Bingo speichert, wo oder wie lange, muss der Abschnitt „Bingo“ auf der Vereinsseite nachgezogen werden (Issue in `sebivtt/scpp-homepage`).

### Von der KI entschieden (technisch)

1. **Ein Baustein `LegalLinks` für beide Seiten** (Anmeldeformular und Startseite nach der Anmeldung), mit den beiden Adressen als einziger Stelle im Code. Aufgebaut wie die Fußzeile der Vereinsseite (Sebastian in der Vorschau, 04.12.2026): „Impressum · Datenschutz“ in dieser Reihenfolge, kleinere Schrift, immer ganz unten am Bildschirm über einem dezenten Strich. Wie dort steht links „© 2026 Ski Club Piste&Prosecco“ mit festem Jahr und rechts „Impressum · Datenschutz“, auf dem iPhone hochkant untereinander (Sebastian in der Vorschau, 05.12.2026: „Die Seiten sollen da identisch sein.“). Abweichend davon die Farbe der Links (die von Bingo, damit sie auch im dunklen Modus lesbar sind) und das neue Fenster (Nr. 2).
2. **Neues Fenster mit `noopener`:** Die fremde Seite bekommt keinen Zugriff auf das Bingo-Fenster und kann es nicht umleiten; das Eingetippte bleibt stehen.
3. **Nur auf den zwei Seiten aus dem Issue,** nicht auf der Code-Seite, beim Namen oder bei Fehlermeldungen: Das Issue verlangt sie dort nicht, und auf diesen Seiten soll nichts vom einen nächsten Schritt ablenken. Von der Code-Seite kommt man über „Andere Mail-Adresse“ zurück zum Anmeldeformular.

## 2026-12-05 Datenschutzerklärung der Vereinsseite nachziehen (#44)

Die Datenschutzerklärung für Bingo steht nur auf der Vereinsseite (Eintrag 2026-12-04, „Datenschutz und Impressum (#26)“). Damit Spielende dort nichts Falsches über ihre Daten lesen, ist die dort genannte Folge jetzt eine feste Arbeitsregel; sie erweitert sie um „wer die Daten sieht“ und darum, dass das Issue in `sebivtt/scpp-homepage` vorher angelegt und hier als Abhängigkeit genannt wird. Wortlaut der Regel: `CLAUDE.md`, Abschnitt „Datenschutz und Sicherheit“. Die Vorlage für Pull Requests und Punkt 2 der unabhängigen Prüfung verweisen darauf (Klärung im Issue #44, 04.12.2026, nach `sebivtt/scpp-homepage#3`, F8).

## 2026-12-05 Erscheinungsbild (#38)

NFA-05 neu in `docs/anforderungen.md` (Wortlaut von Sebastian am 04.12.2026 im Issue #38 freigegeben). Farben, Schriften, Formen und Name nach der Klärung im Issue #38; maßgeblich ist der Text des Issues (Schrift Anton für Überschriften, Systemschrift für Text; das erste Klärungsprotokoll nennt noch Barlow). Beschreibung: `docs/gestaltung.md`.

### Von der KI entschieden (technisch)

1. **Neues Paket `@fontsource/anton`** (Lizenz OFL-1.1, von Fontsource gepflegt, zuletzt aktualisiert Juli 2026): liefert Anton als Datei mit der App aus, mit `font-display: swap` (Systemschrift, bis Anton geladen ist). Selbst eingebunden wäre dasselbe, nur ohne Aktualisierungen über `npm`. Eingebunden ist nur der lateinische Teil (mit Umlauten).
2. **Farben, Schriften, Abstände nur im obersten Abschnitt von `src/index.css`**, als benannte Werte; die Bildschirme nutzen Rollen wie `--color-card`. Dateien, die keine CSS-Werte lesen können (Manifest, `index.html`, Symbole, Anmelde-Mail), wiederholen den Wert, und ein Test vergleicht sie.
3. **Welche Seiten blauviolett sind:** Startseite, Code, Name (dritter Schritt der Anmeldung; „Name ändern“ sieht gleich aus) und die Meldungen beim Start. Alle anderen sind Arbeitsbildschirme. Kleiner Text auf blauvioletten Seiten steht auf einer Karte, weil Weiß auf Blauviolett nur für große Schrift reicht.
4. **Lesbarkeit per Test:** Ein Browser-Test misst auf allen Seiten, hell und dunkel, den Kontrast jedes sichtbaren Texts zu seinem Hintergrund nach WCAG AA. Ausgegraute Knöpfe sind wie in WCAG ausgenommen.
5. **Textgröße des iPhones:** Auf iPhone und iPad nimmt die App die Grundschrift aus der Einstellung „Textgröße“ (`-apple-system-body`), Schriftgrößen in `rem`. Auf dem Mac nicht, dort wäre sie zu klein. Seitliche Abstände und die großen Titel wachsen nur bis zu einem Anteil der Bildschirmbreite mit; sonst bliebe bei doppelter Schrift auf dem iPhone SE kaum Platz (Befund B1 der unabhängigen Prüfung).
6. **Statusleiste durchsichtig** (`black-translucent`): Auf dem Home-Bildschirm reicht das Blauviolett bis unter die Uhrzeit, die dann weiß erscheint.
7. **Logo als Datei `public/logo.svg`**, bis zum Austausch ein selbst gezeichneter Platzhalter (Berg und Schriftzug „SC PISTE & PROSECCO“), ohne Teile aus den Vereinsunterlagen. App-Symbol als eigene Zeichnung (`public/icon.svg`).
8. **Anmelde-Mail:** nur Name und Farben (Code auf Gelb, Link Blauviolett), ohne Bilder und eigene Schrift. Absendername bleibt „Bingo“ (`docs/betrieb.md`, D6); das Issue verlangt dort keine Änderung.

## 2026-12-05 Meine Spiele und Spiel anlegen (#32)

BRT-05 bekommt in `docs/anforderungen.md` den Satz „Titel und Enddatum bleiben änderbar, solange das Spiel läuft.“ (von Sebastian am 04.12.2026 freigegeben, Frage 10 im Protokoll von #4). Klärung und Szenarien im Issue #32.

Nachtrag aus der Vorschau (05.12.2026): Ein Feld kann mehrere erlaubte Nachweise haben, einer davon genügt. BRT-04 bekommt dafür einen neuen Wortlaut (von Sebastian am 05.12.2026 freigegeben, Frage 5 im „Protokoll der Klärung (05.12.2026)“ in #32). Die Voreinstellung in #32 sind vier Häkchen; je Feld folgt in #33, das Abhaken mit mehreren erlaubten Nachweisen in #50.

### Von der KI entschieden (technisch)

1. **Zwei Tabellen, `games` und `players`.** Ein Spiel sehen nur seine Mitspieler, ändern und löschen nur der Ersteller; das prüft die Datenbank (Zugriffsregeln, dazu Rechte nur an einzelnen Spalten). Den Ersteller trägt die Datenbank beim Anlegen selbst als Mitspieler ein. Weitere Mitspieler kommen erst mit dem Einladen (#36) dazu; bis dahin kann niemand über die Schnittstelle jemanden eintragen. Anzeigenamen der Mitspieler zeigt #32 noch nicht; wer sie sehen darf, regelt #36.
2. **Sperren nach dem Start in der Datenbank:** Ein Trigger lehnt nach dem Start jede Änderung an Größe, Freifeld, Schaltern und Voreinstellung ab, nach dem Ende jede Änderung überhaupt, und ein Enddatum, das nicht nach heute (deutsche Zeit) liegt. Start, Ersteller und Anlegezeit kann niemand über die Schnittstelle setzen; Starten kommt mit #6 als eigener Ablauf.
3. **Spielende nur über das Enddatum:** Beendet ist ein gestartetes Spiel ab 0:00 Uhr deutscher Zeit am Tag nach dem Enddatum. Das Beenden von Hand (#7) ergänzt das dort. Ein nie gestartetes Spiel bleibt in Vorbereitung, auch wenn sein Enddatum vorbei ist.
4. **Titel genau in der App, grob in der Datenbank,** wie beim Anzeigenamen (2026-12-04, „Anmeldung (#3)“, Nr. 4): Die App zählt 60 Zeichen so, wie man sie sieht; die Datenbank verlangt nur 1 bis 240 Zeichen ohne Leerzeichen am Rand.
5. **Sofort speichern je Feld:** Jede Änderung speichert nur das geänderte Feld, nacheinander in der Reihenfolge der Eingabe. So überschreiben sich zwei Geräte nicht gegenseitig, und die zuletzt gespeicherte Änderung gilt (G4). Der Titel wird beim Verlassen des Felds gespeichert. „Zurück“ wartet, bis alles gespeichert ist, und speichert Titel und Enddatum noch einmal, wenn sie vom gespeicherten Stand abweichen (nach einem Funkloch, oder wenn Safari das Titelfeld beim Antippen nicht verlässt); nur wenn das scheitert, bleibt die Seite mit der Meldung stehen (unabhängige Prüfung B1, V1). Scheitert das Speichern, bleibt Eingetipptes (Titel, Enddatum) stehen; Schalter und Auswahl springen auf den zuletzt gespeicherten Stand zurück, damit nichts gespeichert aussieht, was es nicht ist (V2).
6. **Kennung des neuen Spiels aus der App:** Wird „Spiel anlegen“ nach einem Funkloch wiederholt, obwohl der erste Versuch angekommen war, scheitert die Wiederholung an der schon vergebenen Kennung; die App lädt dann das vorhandene Spiel. So entsteht kein Spiel doppelt (G4).
7. **Ohne Netz sofort melden:** Supabase wiederholt Leseabfragen bei Netzfehlern selbst, zusammen rund 7 Sekunden. Meldet das Gerät selbst „kein Netz“, zeigt die App die Meldung sofort; bei wackligem Netz, das das Gerät noch als verbunden meldet, bleiben die Wiederholungen.
8. **Seiten ohne eigene Adresse:** „Meine Spiele“, „Neues Spiel“ und die Einstellungen wechseln innerhalb der App; nach dem Neuladen steht man wieder auf „Meine Spiele“. Eigene Adressen braucht es erst für den Einladungslink (#36).
9. **Voreinstellung 5×5** für ein neues Spiel, die übliche Bingo-Größe; das Issue legt keine fest.
10. **Kleine Brettvorschau** in den Einstellungen mit „Frei“ in der Mitte und dem Satz „Nötig sind 24 Aufgaben.“ (Szenario A3); das eigentliche Brett mit Aufgaben kommt mit #33. Wortlaut zur Freigabe in der Vorschau, ebenso „Zurück“, „Spiel anlegen“, „Enddatum entfernen“, „Einstellungen“ und „Nochmal versuchen“.
11. **Rückfrage beim Löschen als Hinweisfenster des Geräts** (`confirm`), wie auf dem iPhone üblich, statt eines eigenen Fensters.
12. **Wer sein Konto löscht, löscht seine Spiele mit,** auch für die Mitspieler; so bleibt kein Spiel ohne Ersteller zurück. Steht in `docs/betrieb.md`, „Konto auf Wunsch löschen“; ob das so bleiben soll, klären #27 und #45.
13. **Datenschutzerklärung der Vereinsseite nicht betroffen:** Ihr Abschnitt „Bingo“ (Stand 04.12.2026) nennt schon die Spielstände, sichtbar für alle Mitspieler eines Spiels, bei Supabase in Frankfurt, gespeichert bis zur Bitte um Löschung. Titel und Einstellungen eines Spiels gehören dazu; neue Dienste, Orte, Fristen oder Empfänger kommen nicht hinzu.
14. **Voreinstellung als Liste in einer Spalte** (`default_proof_types`) statt vier Ja/Nein-Spalten: Die Datenbank prüft die Regeln aus der Klärung selbst („Keiner“ nur allein, mindestens eins, nichts doppelt). Eigene Migration, weil die erste schon in der Testdatenbank ist; die alte Spalte fällt dort gleich weg, weil sie nie in der echten Datenbank war. Beim Übertragen der alten Werte ist die Sperre nach dem Start kurz aus, sonst bräche die Migration an gestarteten Spielen ab.
15. **Tabellenrechte ganz neu vergeben** (unabhängige Prüfung V3, V4; Migration `20261205140000_games_grants.sql`): Supabase gibt angemeldeten Personen an neuen Tabellen voreingestellt auch die Rechte TRUNCATE, TRIGGER und REFERENCES. Über die Schnittstelle der App ist keins davon erreichbar; trotzdem werden an `games` und `players` erst alle Rechte entzogen und dann nur die gewollten neu vergeben, und ein Test prüft die vollständige Liste. Außerdem lehnt die Prüfung der Nachweise eine verschachtelte Liste ausdrücklich ab, statt mit einem Fehler abzubrechen.

## 2026-12-05 Brett füllen (#33)

Klärung und Szenarien im Issue #33 (B1–G8 vom 04.12.2026, Nachtrag M1–M10 vom 05.12.2026). Glossar um „Stichwort“ ergänzt (CONTRIBUTING.md, Abschnitt 1).

### Von der KI entschieden (technisch)

1. **Eine Tabelle `tasks`, eine Zeile je Aufgabe mit ihrem Feld** (Zeile und Spalte ab 0). Ein leeres Feld hat keine Zeile; „Feld leeren“ löscht sie. Ohne Feld (beide leer) steht eine Aufgabe unter „Nicht mehr auf dem Brett“. Das Feld wird als Zeile und Spalte gespeichert, nicht als laufende Nummer: So fallen beim Verkleinern die rechte Spalte und die untere Zeile weg, und die übrigen Aufgaben bleiben, wo sie waren.
2. **Rechte prüft die Datenbank:** Aufgaben sieht der Ersteller immer, Mitspieler erst nach dem Start oder, wenn der Schalter an ist, schon vorher; Fremde nie. Füllen, Leeren, Tauschen und den Nachweis ändern darf nur der Ersteller und nur vor dem Start; danach nur Text und Stichwort, nach dem Ende nichts mehr (Trigger und Zugriffsregeln, Rechte nur an einzelnen Spalten wie in Nr. 15 von #32). Für den Nachweis je Feld gilt dieselbe Prüfung wie für die Voreinstellung. Das Leeren sperrt eine Zugriffsregel, kein Trigger, damit sich ein Konto mit laufenden Spielen weiter löschen lässt (`docs/betrieb.md`).
3. **Verkleinern und Freifeld räumt die Datenbank auf:** Ändert sich Größe oder Freifeld, setzt sie Aufgaben ohne Platz selbst nach „Nicht mehr auf dem Brett“; nichts wird gelöscht. Die App rechnet dasselbe schon beim Umstellen aus, damit die Liste sofort stimmt. Die Liste ist nach Text sortiert.
4. **Zurückholen ins erste leere Feld:** „Zurückholen“ setzt eine Aufgabe aus „Nicht mehr auf dem Brett“ ins erste leere Feld (zeilenweise von oben links); von dort lässt sie sich mit „Tauschen“ weiterschieben. Gibt es kein leeres Feld, ist der Knopf gesperrt. Wortlaut „Zurückholen“ zur Freigabe in der Vorschau. Löschen lassen sich Aufgaben in dieser Liste nicht; das Issue verlangt es nicht („nichts geht verloren“).
5. **Tauschen in einem Schritt:** Eine Datenbank-Funktion (`swap_cells`) tauscht beide Felder in einer Transaktion; ist das andere Feld leer, verschiebt sie die Aufgabe. Sie läuft mit den Rechten der aufrufenden Person, also gelten dieselben Zugriffsregeln und Sperren. Dass ein Feld nur eine Aufgabe hat, prüft die Datenbank erst am Ende der Transaktion; so scheitert bei zwei gleichzeitigen Tauschvorgängen einer, ohne dass etwas verloren geht. Antippen desselben Felds oder „Abbrechen“ unter dem Hinweis bricht das Tauschen ab.
6. **Fenster als echtes Fenster des Browsers** (`dialog`): Die Seite dahinter ist gesperrt, die Vorlesefunktion liest nur das Fenster. Gespeichert wird erst mit „Speichern“ oder „Speichern und weiter“, nicht bei jeder Eingabe; scheitert es, bleiben Text, Stichwort und Häkchen im Fenster stehen. Die Kennung einer neuen Aufgabe erzeugt die App vorher, damit eine nach einem Funkloch wiederholte Eingabe keine zweite Aufgabe ergibt (wie Nr. 6 von #32). Zusätzlich gibt es „Abbrechen“ zum Schließen ohne Speichern und für Mitspieler „Schließen“ (Wortlaut zur Freigabe in der Vorschau). Die Knöpfe zum Speichern sind gesperrt, solange die Aufgabe leer ist; vor dem Start leert „Feld leeren“ ein Feld.
7. **„Speichern und weiter“** öffnet das nächste Feld zeilenweise, ohne das Freifeld, nach dem Start das nächste gefüllte; nach dem letzten Feld schließt sich das Fenster.
8. **Stichwort:** Vorgeschlagen ist das erste Wort der Aufgabe ohne Satzzeichen am Ende, auf 12 Zeichen gekürzt, damit der Vorschlag ohne Meldung gespeichert werden kann. Der Vorschlag folgt dem Text, bis das Stichwort selbst geändert wird. Bis 5×5 zeigt das Fenster kein Stichwort, und ein früher gespeichertes bleibt unberührt, falls das Brett wieder größer wird. Auf dem Brett steht bei 6×6 und 7×7 das Stichwort (ohne Stichwort der Text), bis 5×5 der Text.
9. **Höchstlängen genau in der App, grob in der Datenbank,** wie beim Titel (Nr. 4 von #32): 120 und 12 Zeichen, wie man sie sieht; die Datenbank verlangt höchstens das Vierfache und keine Leerzeichen am Rand.
10. **Gleiche Aufgabe:** Der Hinweis „Steht schon auf Feld 7.“ erscheint schon beim Tippen unter dem Feld „Aufgabe“; Aufgaben unter „Nicht mehr auf dem Brett“ zählen nicht, weil sie kein Feld haben. Felder zählen zeilenweise von oben links ab 1.
11. **Zeichen für die Nachweise selbst gezeichnet** (Kamera, Filmkamera, Person mit Haken), mit der App ausgeliefert. Vorgelesen wird je Feld zuerst „Feld 3:“ mit der Aufgabe, dann der Nachweis in Worten, z. B. „Nachweis: Foto oder Bestätigung“; ein leeres Feld heißt „Feld 4: leer“. Aussehen zur Entscheidung in der Vorschau.
12. **Brett ohne Karte über die ganze Breite,** über den Einstellungen; so ist bei 7×7 auf einem iPhone mit 390 Punkten Breite jedes Feld mindestens 44 Punkte groß, die Fläche, die Apple zum Antippen empfiehlt. Auf dem iPhone SE (320 Punkte) sind es rund 38. Die kleine Brettvorschau bleibt nur bei „Neues Spiel“; der Satz „Nötig sind 24 Aufgaben.“ steht beim Ersteller vor dem Start jetzt unter dem Brett, darunter „Noch … Felder ohne Aufgabe“.
13. **Spiel und Aufgaben werden zusammen geladen,** bevor die Seite erscheint; sonst gäbe es ohne Netz zwei Meldungen auf einmal (Fund eines bestehenden Tests). Danach lädt die App die Aufgaben neu, wenn Größe oder Freifeld gespeichert sind und nach Tauschen oder Zurückholen.
14. **Mitspieler lesen den Anzeigenamen des Erstellers** ihrer Spiele (Zugriffsregel an `profiles`), für „Tom bereitet das Brett noch vor.“. Wer die Namen aller Mitspieler sieht, regelt weiter #36.
15. **Nach dem Start** zeigt das Fenster des Erstellers die Häkchen gesperrt und weder „Tauschen“ noch „Feld leeren“; bei 6×6 und 7×7 darf auch das Stichwort nicht leer werden (App und Datenbank, unabhängige Prüfung, Befund 1, Migration `20261205160000_tasks_keyword_locked.sql`); leere Felder lassen sich nicht mehr antippen. „Nicht mehr auf dem Brett“ und „Noch … Felder ohne Aufgabe“ stehen nur vor dem Start da. Was beim Start mit Aufgaben ohne Feld geschieht, klärt #6.
16. **Datenschutzerklärung der Vereinsseite nicht betroffen:** Aufgaben gehören wie Titel und Einstellungen zu den Spielständen, die ihr Abschnitt „Bingo“ (Stand 04.12.2026) schon nennt: sichtbar für die Mitspieler eines Spiels, bei Supabase in Frankfurt, gespeichert bis zur Bitte um Löschung. Dass Mitspieler den Anzeigenamen des Erstellers sehen, steht dort ebenfalls. Neue Dienste, Orte, Fristen oder Empfänger kommen nicht hinzu.

## 2026-12-05 Einladen und Beitreten (#36)

EIN-01 bekommt in `docs/anforderungen.md` den Wortlaut „… Wer ihn öffnet, sich anmeldet und ‚Beitreten‘ tippt, ist Mitspieler; in der App geht es auch mit einem Code. …“ (von Sebastian am 04.12.2026 freigegeben, Frage 10 im „Protokoll der Klärung (04.12.2026)“ in #5). Klärung und Szenarien im Issue #36. Glossar um „Einladungscode“, „Einladungsseite“ und „Beitreten“ ergänzt.

### Von der KI entschieden (technisch)

1. **Link und Code sind dasselbe:** Der Link lautet `…/einladung/<Code>`, also gilt und endet er genau wie der Code. Erneuern (#37) ändert nur den Code.
2. **Eigene Tabelle `game_invites` für die Codes,** nicht eine Spalte in `games`: Mitspieler lesen ihr Spiel, den Code aber nicht, weil laut Issue der Ersteller teilt. Den Code liest über die Schnittstelle nur der Ersteller; setzen oder ändern kann ihn niemand, die Datenbank vergibt ihn beim Anlegen selbst (auch für schon vorhandene Spiele). „Einladen“ und „Link kopieren“ sieht deshalb nur der Ersteller, und nur, solange das Spiel nicht beendet ist.
3. **Code aus 32 Zeichen** (A–Z und 2–9 ohne 0, O, 1, I), zufällig aus der Zufallsquelle für Schlüssel (`pgcrypto`), nicht aus der einfachen, die sich vorhersagen lässt. Das ergibt gut eine Milliarde Codes.
4. **Ansehen und Beitreten über zwei Datenbank-Funktionen** (`invite_preview`, `join_game`), nur für Angemeldete. Ohne Anmeldung fragt die App die Datenbank gar nicht, die Einladungsseite zeigt dann nur den festen Satz (V2). Titel, Größe, Enddatum und Name des Erstellers gibt `invite_preview` nur heraus, wenn man beitreten kann; sonst nur, warum nicht.
5. **Durchprobieren gesperrt:** Nach 10 falschen Codes in 15 Minuten nimmt die Datenbank von diesem Konto vorerst keinen Code mehr an, auch keinen richtigen (sonst ließe sich weiter raten). Dafür merkt sie sich falsche Versuche je Konto (Tabelle `invite_attempts`, für niemanden über die Schnittstelle lesbar) und löscht sie nach 15 Minuten. Raten dauerte so je Konto Jahrzehnte; jedes weitere Konto braucht eine eigene Mail-Adresse. Meldung „Zu viele falsche Codes. Versuch es in 15 Minuten noch einmal.“ (in der Vorschau von Sebastian freigegeben). Ein Code in falscher Form (z. B. zu kurz), auch in einem Link, prüft schon die App; er zählt nicht als Versuch (unabhängige Prüfung, Befund 4). Wer mit dem Code seines eigenen Spiels kommt, landet auch während der Sperre darin (Befund 5); das verrät nichts zum Raten. Gleichzeitig abgeschickte Codes eines Kontos zählen nacheinander, sonst kämen sie über 10 hinaus (Befund 9; Migration `20261205180000_invites_attempts.sql`).
6. **Höchstens 30 und gleichzeitiges Beitreten:** `join_game` sperrt das Spiel kurz, zählt dann die Mitspieler und trägt ein. Zwei gleichzeitige Beitritte zählen so nacheinander (G2); ein zweiter Tipp derselben Person findet sie schon eingetragen (G1).
7. **Gleicher Name:** Ob im Spiel schon jemand so heißt, vergleicht die Datenbank selbst, ohne Rücksicht auf Groß- und Kleinschreibung; die App bekommt nur „ja“ oder „nein“, keine Namen. Der Hinweis kommt beim Antippen von „Beitreten“, vor dem Beitritt; „So lassen“ tritt bei, „Name ändern“ öffnet die Namensseite und führt danach zurück zur Einladung. Die Namen aller Mitspieler braucht #36 damit nicht; wer sie sieht, kommt mit der Mitspielerliste (#37). Wer den Link hat, könnte durch wiederholtes Umbenennen herausfinden, ob ein bestimmter Name im Spiel vorkommt (Befund 6); das bleibt so, weil er ohnehin beitreten und dann alle Namen sehen kann.
8. **Zurück zur Einladung nach der Anmeldung:** Die App merkt sich einen geöffneten Einladungslink auf dem Gerät und zeigt danach die normale Adresse. So übersteht die Einladung die Anmeldung, auch wenn das iPhone die Seite beim Wechsel in die Mail-App neu lädt oder der Link aus der Mail auf die Startseite führt. Verlässt man die Einladung (Beitreten, Zurück), vergisst die App sie.
9. **Code in der App:** „Spiel beitreten“ führt zu einem Codefeld ohne Autokorrektur und Wortvorschläge, Leerzeichen und Kleinschreibung zählen nicht; „Weiter“ zeigt die Einladungsseite (Wortlaut „Weiter“ in der Vorschau freigegeben). Ein Spiel, in dem man schon ist, öffnet sich direkt (E7).
10. **„Einladen“ nur, wo es ein Teilen-Menü gibt** (iPhone, Safari am Mac); sonst bleibt „Link kopieren“ mit der Bestätigung „Link kopiert.“ (in der Vorschau freigegeben).
11. **Keine Links zu Impressum und Datenschutz auf der Einladungsseite ohne Anmeldung,** wie bei den übrigen Schritten der Anmeldung (2026-12-04, „Datenschutz und Impressum (#26)“, Nr. 3); „Anmelden“ führt zum Anmeldeformular, das sie zeigt.
12. **Code zusammen mit dem Spiel laden:** Die Spielseite lädt Spiel, Aufgaben und Einladungscode zusammen und erscheint erst, wenn alles da ist (wie Nr. 13 von #33). Getrennt geladen, gab es ohne Netz zwei Meldungen auf einmal; das zeigte ein bestehender Test aus #32. Scheitert eins davon, gilt „Nochmal versuchen“ für die ganze Seite (Befund 7). Ein kaputter Einladungslink, der sich nicht entschlüsseln lässt, zeigt die Meldung „ungültig“ statt einer weißen Seite (Befund 1).
13. **Datenschutzerklärung der Vereinsseite nicht betroffen** (von Sebastian am 05.12.2026 bestätigt, Vorschau-Kommentar in #36 und Antwort zu Befund 2 der unabhängigen Prüfung): Dass angemeldete Link-Inhaber Titel und Namen des Erstellers schon vor dem Beitritt sehen, gehört zu „sehen alle Mitspieler deines Spiels“, weil der Ersteller den Link selbst an künftige Mitspieler gibt. Die Fehlversuche je Konto (15 Minuten) sind eine kurzlebige Schutzmaßnahme ohne neue Dienste, Orte oder Empfänger. Der im Browser gemerkte Einladungscode gehört zur Anmeldung, die der Abschnitt „Im Browser“ schon nennt, und ist technisch nötig.

## 2026-12-05 Mitspieler verwalten (#37)

EIN-02 bekommt in `docs/anforderungen.md` den Satz „Entfernte kann er wieder zulassen. Mitspieler außer dem Ersteller können selbst austreten.“ (von Sebastian am 04.12.2026 freigegeben, Text von #37 und „Protokoll der Klärung (04.12.2026)“ in #5). Klärung und Szenarien im Issue #37. Glossar um „Entfernen“, „Wieder zulassen“, „Austreten“ und „Link erneuern“ ergänzt.

**Regel zum Löschen beim Entfernen und Austreten** (Akzeptanzkriterium 3 von #37; #6 bis #10 halten sich daran): Entfernen und Austreten löschen Brett, Haken und Beweise der Person; sie verschwindet aus Rangliste und Verlauf. Bestätigungen, die sie anderen gegeben hat, bleiben gültig. Fällt dadurch der Gewinner weg, ist Gewinner, wer unter den Verbleibenden als Erster ein Bingo hatte. Technisch heißt das für diese Issues: Alles, was einem Mitspieler gehört (Brett, Haken, Beweise), hängt an seiner Zeile in `players` und wird mit ihr gelöscht (`on delete cascade`); Beweisdateien im Speicher löscht die Datenbank nicht von selbst, das regelt das Issue zu den Beweisen. Eine Bestätigung hängt dagegen am bestätigten Feld, nicht an der Person, die bestätigt hat. Der Gewinner wird aus den verbleibenden Haken bestimmt, nicht einmal festgehalten.

### Von der KI entschieden (technisch)

1. **Eigene Tabelle `removed_players` für „Entfernt“:** Wer entfernt ist, steht dort, bis der Ersteller ihn wieder zulässt; Ausgetretene stehen dort nicht, sie können wieder beitreten. Lesen darf die Tabelle nur der Ersteller des Spiels; eintragen und löschen niemand direkt, nur die Funktionen aus Nr. 2. Ein gelöschtes Spiel oder Konto nimmt die Einträge mit (`docs/betrieb.md`, „Konto auf Wunsch löschen“).
2. **Entfernen, Wieder zulassen, Austreten und Link erneuern als Datenbank-Funktionen** (`remove_player`, `readmit_player`, `leave_game`, `renew_invite`), die selbst prüfen, wer was darf: nur der Ersteller entfernt, lässt zu und erneuert; der Ersteller kann sich weder entfernen noch austreten; nach dem Spielende lehnen sie Entfernen und Austreten ab. Sie sperren das Spiel kurz, wie `join_game` (2026-12-05, #36, Nr. 6); so laufen Entfernen, Austreten und Beitreten nacheinander, und wer gerade entfernt wird, kommt nicht gleichzeitig wieder hinein (G4, soweit es ihn ohne Abhaken schon gibt). Zweimal entfernen gilt als einmal.
3. **Nur wer mitspielt, kann entfernt werden:** Sonst könnte der Ersteller beliebige Konten auf „Entfernt“ setzen und so deren Anzeigenamen sehen.
4. **Wer welche Namen sieht** (Zugriffsregel an `profiles`): Mitspieler die Namen aller Mitspieler gemeinsamer Spiele, der Ersteller zusätzlich die der von ihm Entfernten. Das ersetzt den Vorbehalt in Nr. 14 von #33 und Nr. 7 von #36. Mail-Adressen stehen weiter nur in `auth.users`, das über die Schnittstelle nicht erreichbar ist.
5. **Liste über eine Funktion `list_players`,** die mit den Rechten der aufrufenden Person läuft: Wer das Spiel nicht sieht, bekommt nichts; die Entfernten bekommt nur der Ersteller. Reihenfolge: Mitspieler nach Beitritt (der Ersteller zuerst), Entfernte nach dem Zeitpunkt des Entfernens.
6. **Entfernte und der Link:** Die Einladung zeigt „Du wurdest aus diesem Spiel entfernt.“ ohne Titel und Namen und ohne „Nochmal versuchen“; das zählt nicht als falscher Code. Das gilt auch mit einem erneuerten Code. In der App selbst verschwindet das Spiel aus „Meine Spiele“; ist die Spielseite noch offen, führt das nächste Laden dorthin zurück.
7. **Rückfragen als Hinweisfenster des Geräts,** wie beim Löschen eines Spiels (2026-12-05, #32, Nr. 11), mit dem Wortlaut aus dem Issue. „Wieder zulassen“ fragt nicht nach: Das Issue verlangt es nicht, und es ändert nichts, bis die Person selbst beitritt.
8. **„Link erneuern“ in der Karte „Mitspieler einladen“** unter „Link kopieren“, weil es Link und Code dort ändert; der neue Code steht sofort da. Platz und Aussehen zur Entscheidung in der Vorschau. „Austreten“ steht als roter Knopf unter der Mitspielerliste.
9. **Nach dem Spielende nur noch die Namen:** keine Knöpfe zum Entfernen, Wieder zulassen oder Austreten; die Karte „Mitspieler einladen“ fehlt dann schon seit #36. Wieder zulassen und Erneuern lehnt die Datenbank nach dem Ende nicht ab, weil sie dann nichts mehr bewirken: Beitreten geht nicht mehr.
10. **Datenschutzerklärung der Vereinsseite betroffen:** Dass alle Mitspieler die Anzeigenamen sehen, steht dort schon. Neu sind die Liste „Entfernt“ (nur für den Ersteller, bis zum Wieder zulassen) und das sofortige Löschen beim Entfernen und Austreten; bisher steht dort, Spielstände blieben bis zur Bitte um Löschung. Auf Sebastians Wunsch (Vorschau-Kommentar in #37, 06.12.2026) sammelt `sebivtt/scpp-homepage#36` diese und künftige Änderungen am Abschnitt „Bingo“; #37 nennt es als Abhängigkeit.
11. **Befunde der unabhängigen Prüfung (alle gering):** B1: Wer genau während „Link erneuern“ mit dem alten Code beitrat, kam noch hinein; `find_invite` prüft den Code jetzt nach dem Sperren des Spiels noch einmal (Migration `20261206120000_find_invite_recheck_code.sql`). B2: Tippt der Ersteller „Entfernen“ bei jemandem, der gerade selbst ausgetreten ist, verschwindet die Person ohne Fehlermeldung aus der Liste, ohne unter „Entfernt“ zu landen. B3: Geht die Antwort auf „Link erneuern“ verloren, lädt die Karte den Code neu, damit kein ungültiger Code zum Teilen dasteht; während der Anfrage ist der Knopf gesperrt.

## 2026-12-06 Spiel starten und Felder ohne Nachweis abhaken (#6)

SPL-02 bekommt in `docs/anforderungen.md` den Satz „Einen Haken ohne Nachweis kann man zurücknehmen, solange das Spiel läuft. Mitspieler sehen die Bretter der anderen, nur lesend.“ (von Sebastian am 04.12.2026 freigegeben, Frage 7 im „Protokoll der Klärung (04.12.2026)“ in #6). Klärung und Szenarien im Issue #6, Nachtrag G11 vom 06.12.2026. Glossar um „Eigenes Brett“, „Starten“, „Abhaken“ und „Haken zurücknehmen“ ergänzt (von Sebastian am 06.12.2026 im Chat freigegeben).

**Aufgaben unter „Nicht mehr auf dem Brett“ beim Start** (beantwortet die offene Frage aus Nr. 15 von „Brett füllen (#33)“; Sebastian am 06.12.2026, „Protokoll der Nachklärung“ in #6): Sie bleiben gespeichert, kommen aber auf kein Brett; die Rückfrage beim Start nennt ihre Zahl. Nach dem Start sieht sie niemand mehr, auch nicht über die Datenbank-Schnittstelle. Vor dem Start sieht sie nur der Ersteller, auch wenn „Aufgaben vorher sichtbar“ eingeschaltet ist; die App zeigt die Liste ohnehin nur ihm (Befund B-1 der unabhängigen Prüfung).

### Von der KI entschieden (technisch)

1. **Eine Tabelle `board_cells` für die eigenen Bretter:** je Mitspieler und Aufgabe eine Zeile mit dem Feld auf seinem Brett und dem Zeitpunkt des Hakens (leer heißt offen). Die Aufgabe selbst bleibt in `tasks`; so sehen alle die Korrekturen des Erstellers, und Haken bleiben (S8). Die Zeile hängt an der Zeile in `players` und geht beim Entfernen und Austreten mit ihr weg (Regel aus „Mitspieler verwalten (#37)“). Das Freifeld hat keine Zeile; es gilt immer als erledigt.
2. **Mischen in der Datenbank:** Beim Start (Trigger auf `games.started_at`) und beim Beitritt danach (Trigger auf `players`) verteilt die Datenbank die Aufgaben, mit eigener Anordnung zufällig, sonst wie beim Ersteller. Der Zufall kommt aus der sicheren Zufallsquelle (`gen_random_uuid`), wie beim Einladungscode. Starten und Beitreten sperren dieselbe Zeile in `games`, also bekommt jeder genau ein Brett. Über die Schnittstelle schreibt niemand in `board_cells`; lesen dürfen alle Mitspieler des Spiels.
3. **Starten, Abhaken, Zurücknehmen als Datenbank-Funktionen** (`start_game`, `check_cell`, `uncheck_cell`), die selbst prüfen: nur der Ersteller startet, nur ohne leeres Feld (bei 6×6 und 7×7 auch nicht ohne Stichwort, wie „Noch … Felder ohne Aufgabe“) und nicht nach dem Enddatum; ein Enddatum heute ist erlaubt, das Spiel läuft dann bis 23:59 Uhr. Ein zweites Starten ändert nichts. Abhaken und Zurücknehmen nur auf dem eigenen Brett, nur solange das Spiel läuft und nur bei Nachweis „keiner“. Ein zweites Abhaken (zwei Geräte) behält den ersten Zeitpunkt; dafür sperrt die Funktion die Zeile kurz (G6).
4. **Ein Tipp öffnet bei jeder Größe die Karte;** der Ersteller korrigiert nach dem Start von dort mit „Aufgabe korrigieren“ (Wortlaut zur Freigabe in der Vorschau) im Fenster aus #33. „Speichern und weiter“ folgt dabei den Feldern seines eigenen Bretts. Zwei Rauchtests aus #33 öffnen das Fenster deshalb jetzt über die Karte.
5. **Rückfragen:** Vor dem Start ein eigenes Fenster mit „Starten“ und „Abbrechen“, weil das Hinweisfenster des Geräts nur „OK“ kennt (anders als Nr. 11 von #32). Die Rückfrage zu „Doch nicht erledigt“ steht in der Karte selbst, damit nicht zwei Fenster übereinanderliegen. Ist das Enddatum schon vorbei, kommt die Meldung schon beim Antippen von „Spiel starten“, ohne Rückfrage.
6. **Aussehen:** Erledigte Felder sind sonnengelb wie das Freifeld, mit Haken oben links; vorgelesen „Feld 7: Glühwein getrunken, erledigt“. Das Freifeld lässt sich nach dem Start antippen und zeigt „Freifeld – von Anfang an erledigt.“. Über dem Brett steht der Zähler. Zur Entscheidung in der Vorschau.
7. **„Brett von Ben“** liegt über der Spielseite, die darunter erhalten bleibt. Eigenes und fremdes Brett laden Aufgaben und Haken neu, wenn man in die App zurückkehrt; dazwischen gibt es keine Live-Aktualisierung.
8. **Das eigene Brett lädt die Spielseite zusammen mit Spiel und Aufgaben** (wie Nr. 13 von #33); nach dem Start lädt sie alles neu.
9. **Datenschutzerklärung der Vereinsseite nicht betroffen:** Bretter, Haken und ihre Zeitpunkte gehören zu den Spielständen, die ihr Abschnitt „Bingo“ schon nennt, sichtbar für die Mitspieler eines Spiels, bei Supabase in Frankfurt. Gelöscht werden sie wie die übrigen Spielstände, beim Entfernen und Austreten sofort (das sammelt schon `sebivtt/scpp-homepage#36`). Neue Dienste, Orte, Fristen oder Empfänger kommen nicht hinzu.
10. **Befunde der unabhängigen Prüfung:** V-1 (mittel, im Test nachgestellt): Leerte der Ersteller auf einem zweiten Gerät ein Feld, während der Start lief, fehlte das Feld danach auf allen Brettern. Ein Trigger beim Leeren sieht jetzt nach dem Warten unter einer Sperre auf das Spiel noch einmal nach (Migration `20261206140000_tasks_clear_while_starting.sql`); Spiel und Konto lassen sich weiter löschen. Gleichzeitiges Tauschen ließ sich nicht nachstellen; Tests sichern beide Reihenfolgen ab, ebenso Beitreten und Starten gleichzeitig (B-3). B-4: Wer das Spiel vor dem Start offen hat, sieht beim Zurückkehren in die App sein Brett, sobald gestartet ist. B-5: Scheitert das Neuladen des eigenen Bretts, gibt es „Nochmal versuchen“ wie beim fremden Brett. B-6 (Meldung „cells_missing“, wenn auf dem zweiten Gerät ein Feld genau vor dem Start geleert wird) bleibt: sehr selten, nichts geht verloren, und nach dem Neuladen steht der Hinweis „Noch 1 Feld ohne Aufgabe“.

## 2026-12-22 Die KI leitet das Projekt

Auftrag von Sebastian (22.12.2026, wörtlich aus dem Chat): „Im Anschluss wirst du die weitere Umsetzung selbst steuern. Ich möchte nur gefragt werden, wenn es wesentliche Entscheidungen gibt, die ich treffen muss. Ansonsten arbeitest du eigenständig. Dafür muss vermutlich auch eine Regel für dieses Projekt angepasst werden, dass du geklärt setzen darfst.“

1. **Die KI klärt Issues selbst und setzt `geklärt`.** Die Bedingungen stehen im Skill `grill-me`, Abschnitt 8. `.claude/hooks/sperren.py` sperrt das Label nicht mehr; alle anderen Sperren bleiben, jetzt mit Test (`tests/unit/sperren.test.ts`).
2. **Was wesentlich ist,** steht in `CLAUDE.md`, „Zusammenarbeit mit Sebastian“. Die Liste hat die KI vorgeschlagen; Sebastian nimmt sie mit dem Übernehmen des Pull Requests an.
3. **Szenarien, Vorschau und neue Issues warten nicht mehr auf Sebastians Okay,** sonst müsste er je Issue weiter drei- bis viermal antworten. Er sieht alles spätestens am Pull Request.
4. **Pull Requests übernimmt weiter nur Sebastian.** Das hat er nicht freigegeben, und es ist die letzte Stelle, an der ein Mensch prüft, bevor etwas online geht.
5. **Eine Steuerungssession** klärt und startet die Umsetzungen. Das ersetzt aus 2026-12-03 „Vorklärung des Projekts“, Abschnitt „Arbeitsweise“, den Verzicht darauf.

## 2026-12-29 Passwörter verwerfen (#56)

**Von Sebastian entschieden:** „Soll die Datenbank Passwörter grundsätzlich verwerfen?“ – „Ja, verwerfen“ (29.12.2026, Chat der Umsetzung). Klärung und Szenarien im Issue #56, jeweils „gültige Fassung“.

### Von der KI entschieden (technisch)

1. **Trigger auf `auth.users`** (eine Regel, die die Datenbank beim Speichern selbst ausführt; Migration `20261229120000_never_store_passwords.sql`): Er leert das Passwortfeld, bevor gespeichert wird. Der Anmeldedienst nimmt eine Registrierung mit Passwort weiter an, aber jede Anmeldung damit scheitert, auch fürs eigene Konto. Das gilt lokal und online gleich und braucht keine Einstellung bei Supabase; einen Schalter nur für Passwörter gibt es in den lokalen Einstellungen nicht.
2. **Risiko:** Die Tabelle gehört Supabase; ändert Supabase sie, könnte der Trigger das Anmelden stören. Deshalb ist er so klein wie möglich, und `docs/betrieb.md`, „Wenn etwas schiefgeht“, nennt den Befehl zum Abschalten.
3. **„Confirm email“ bleibt trotzdem eingeschaltet, jetzt auch lokal:** Ohne den Schalter gäbe die Registrierung selbst schon eine Anmeldung, ganz ohne Passwortprüfung; das verhindert der Trigger nicht. Darauf stützt sich auch „jedes weitere Konto braucht eine eigene Mail-Adresse“ (2026-12-05, „Einladen und Beitreten (#36)“, Nr. 5). Beides zusammen verhindert, dass jemand über eine Registrierung mit Passwort in ein fremdes Konto kommt; über andere Wege sagt das nichts. Ein Test vergleicht Anleitung und lokale Einstellung; ob der Schalter online an ist, kann er nicht sehen.
4. **Datenschutzerklärung der Vereinsseite nicht betroffen:** keine neuen Daten, Orte, Fristen oder Empfänger.
5. **Befunde der unabhängigen Prüfung:** Befund 3 (mittel): Wer schon mit einem Passwort angemeldet war, blieb es auch nach dem Leeren. Eine zweite Migration (`20261229130000_end_password_sessions.sql`) beendet diese Anmeldungen; solche mit Code oder Link bleiben. Befund 2 (gering): Nr. 3 versprach zu viel und ist jetzt auf Passwörter beschränkt. Befund 1 betrifft diese Änderung nicht und hat ein eigenes Issue.

## 2026-12-29 Ändern der Mail-Adresse ablehnen (#92)

**Von Sebastian entschieden:** „Soll ich #92 mit dieser zweiten Regel klären und noch vor #7 umsetzen lassen?“ – „Ja, #92 zuerst“ (29.12.2026, Chat der Steuerungssession). Klärung und Szenarien im Issue #92.

### Von der KI entschieden (technisch)

1. **Zweiter Trigger auf `auth.users`** (eine Regel, die die Datenbank beim Speichern selbst ausführt; Migration `20261229140000_reject_email_change.sql`): Die App bietet das Ändern der Mail-Adresse nicht an, der Anmeldedienst nimmt es an der App vorbei aber an. Die Datenbank lehnt es jetzt mit einem Fehler ab, lokal und online gleich. Das gilt für alle Angemeldeten; die Verwaltung mit dem geheimen Schlüssel kann eine Adresse weiterhin ändern.
2. **Ablehnen statt still verwerfen:** Ein Fehler ist eindeutig, und beim Spielen sieht ihn niemand.
3. **Begonnene, noch nicht bestätigte Änderungen verfallen** beim Veröffentlichen. Wer angemeldet ist, bleibt es.
4. **#28 muss die Regel durch eine sichere Fassung ersetzen,** nicht nur entfernen: Die Bestätigung per Mail, wie der Dienst sie mitbringt, reicht als Schutz der Konten nicht aus.
5. **Bekannte Einschränkung:** Der Dienst verschickt trotz der Ablehnung noch seine englische Mail „Confirm your new email address“; der Link darin ist ungültig.
6. **Risiko wie bei #56:** Die Tabelle gehört Supabase; ändert Supabase sie, könnte der Trigger das Anmelden stören. `docs/betrieb.md`, „Wenn etwas schiefgeht“, nennt den Befehl zum Abschalten.
7. **Datenschutzerklärung der Vereinsseite nicht betroffen:** keine neuen Daten, Orte, Fristen oder Empfänger.
8. **Befunde der unabhängigen Prüfung,** alle gering: Zwei Erwartungen in den Tests waren zu ungenau und sind geschärft, und Nr. 1 nennt jetzt die Ausnahme für die Verwaltung. Eine Nebenwirkung bei den Mail-Grenzen bleibt bis #28 bestehen, die Stundengrenze gilt weiter.

## 2026-12-29 Bingo, Gewinner, Rangliste und Spielende (#7)

SPL-03 und SPL-05 bekommen in `docs/anforderungen.md` die Sätze aus dem Issue #7 (von Sebastian am 04.12.2026 freigegeben, Frage 7 im „Protokoll der Klärung (04.12.2026)“ in #7). Klärung und Szenarien im Issue. Glossar um „Gewinner“, „Beenden“ und „Nachfrist“ ergänzt.

### Von der KI entschieden

1. **Die Datenbank rechnet Bingos, Plätze und Gewinner bei jeder Abfrage aus den Haken** (`leaderboard`, für „Meine Spiele“ `game_winners`). So kann sie niemand setzen, und Entfernte fallen von selbst heraus. Beide prüfen selbst, ob die aufrufende Person mitspielt, einmal je Spiel statt je Haken; sonst wäre die Rangliste bei 30 Personen und 7×7 spürbar langsam. Die App zählt die vollen Reihen nur zum Hervorheben noch einmal; ein Test vergleicht beide bei allen Brettgrößen.
2. **Zwei Zeitpunkte je Haken:** `checked_at` ist der vom Handy (liegt er vor dem Spielstart oder in der Zukunft, die Ankunft), `arrived_at` die Ankunft beim Server. Sie entscheidet nur, wenn zwei Bingos zum selben Zeitpunkt voll wurden.
3. **Beenden von Hand** steht in `games.ended_at` und kommt nur über `end_game` hinein. Ob ein Spiel beendet ist, sagt in der Datenbank nur noch `game_has_ended`; vorher stand die Regel an mehreren Stellen. Das ergänzt Nr. 3 von „Meine Spiele und Spiel anlegen (#32)“. Ein zweites Beenden ändert nichts und ist kein Fehler.
4. **Abhaken und Beenden gleichzeitig (G13):** Abhaken sperrt das Spiel kurz gegen das Beenden, nicht gegen andere Haken. Ein Haken kommt so entweder vor dem Ende an und zählt, oder er wird abgelehnt.
5. **Hinweis zur Nachfrist:** Nach Mitternacht heißt es „Bis heute 12:00 Uhr“ statt „Bis morgen“. Endet ein Spiel am Enddatum, sieht man den Hinweis immer erst nach Mitternacht; „morgen“ wäre dann falsch.
6. **Sieger nach Punkten erst nach der Nachfrist,** auf der Spielseite und in „Meine Spiele“: Bis dahin kann noch ein Bingo eintreffen. Wer ein Bingo hat, steht dagegen sofort als Gewinner da. Teilen sich mehrere Platz 1, werden alle genannt; das folgt aus „gleicher Platz“ und „Platz 1 ist Sieger nach Punkten“.
7. **Aussehen:** Erledigte Felder sind schon seit #6 sonnengelb; volle Reihen heben sich deshalb durch einen Rahmen ab, auch auf fremden Brettern. „Spiel beenden“ steht rot ganz unten, wo vor dem Start „Spiel löschen“ steht.
8. **Datenschutzerklärung der Vereinsseite nicht betroffen:** Ankunft der Haken und Ende des Spiels gehören zu den Spielständen, die ihr Abschnitt „Bingo“ schon nennt, sichtbar für die Mitspieler, bei Supabase in Frankfurt. Neue Dienste, Orte, Fristen oder Empfänger kommen nicht hinzu.
9. **Befunde der unabhängigen Prüfung:** Befund 1 (hoch): Die Migration hatte denselben Zeitstempel wie die von #56, das hätte das Veröffentlichen gestört; sie ist umbenannt, und ein Test meldet doppelte Zeitstempel. Befund 2 (mittel): Verstrich das Enddatum bei offener App, blieben „Spiel beenden“ und das Einladen stehen; die Seite lädt jetzt bei jedem Wechsel des Zustands neu. Befund 4 (gering): „Meine Spiele“ lädt beim Zurückkehren in die App neu.

## 2026-12-29 Bestätigung durch einen Mitspieler (#8)

NAW-04 und SPL-05 bekommen in `docs/anforderungen.md` die Sätze aus dem Issue #8 (von Sebastian am 04.12.2026 freigegeben, Frage 8 im „Protokoll der Klärung (04.12.2026)“ in #8). Klärung und Szenarien im Issue. Glossar um „Anfrage“, „Zeuge“, „Ablehnen“, „Zurückziehen“ und „Letzter Besuch“ ergänzt.

**Von Sebastian entschieden** (29.12.2026, Protokoll in #8): Den Zeitpunkt des letzten Besuchs sieht kein Mitspieler, und er wird mit dem Konto gelöscht. Den Ablehnungsgrund sieht nur, wer gefragt hat. Wird jemand entfernt oder tritt er aus, verschwindet sein Name: Von ihm bestätigte Felder bleiben erledigt („Feld bleibt, Name weg“, Frage 4 im Protokoll von `sebivtt/scpp-homepage#106`), bei von ihm abgelehnten bleibt der Grund, bis neu gefragt wird, und Anfragen, in denen er als Zeuge genannt ist, laufen weiter (Protokoll in #8, „Ergänzung 2“).

### Von der KI entschieden

1. **Eigene Tabelle `confirmation_requests`,** höchstens eine Anfrage je Feld. Zurückziehen und „Doch nicht erledigt“ löschen sie, eine neue Anfrage ersetzt eine abgelehnte samt Grund; so bleibt kein Grund länger gespeichert, als er zu sehen ist. Sie hängt am Feld und geht beim Entfernen und Austreten mit ihm weg (Regel aus „Mitspieler verwalten (#37)“).
2. **Kein direkter Zugriff auf die Tabelle, nur Funktionen:** Zugriffsregeln gelten je Zeile und könnten den Grund nicht einzeln verbergen. Auf fremden Brettern sieht man nur, dass ein Feld wartet, nicht Zeuge, Namen oder eine Ablehnung.
3. **Bestätigt heißt abgehakt:** Beim Bestätigen bekommt das Feld Zeitpunkt und Ankunft der Anfrage. Rangliste und Gewinner rechnen dadurch unverändert weiter.
4. **Zweimal dasselbe ist kein Fehler:** Eine zweite Anfrage (Doppeltipp, zwei Geräte) behält den ersten Zeitpunkt, nur der Zeuge ist der zuletzt gewählte. Dieselbe Antwort derselben Person noch einmal ändert nichts.
5. **Namen werden gelöscht, nicht nur verborgen,** wenn jemand entfernt wird oder austritt; sie kommen auch nach einem Wiederbeitritt nicht zurück.
6. **„Letzter Besuch“ ist das letzte Mal, dass die Startseite zu sehen war.** Öffnen und Zurückkehren in die App zählen als neuer Besuch; nach einem Blick ins Spiel stehen die Bingos noch da. Vermerkt wird er erst, wenn die Seite geladen ist, damit im Funkloch kein Bingo verloren geht. Beim allerersten Besuch steht nichts da. Mehrere neue Bingos einer Person in einem Spiel sind eine Zeile. Neu ist ein Bingo, wenn es seitdem entstanden ist, auch wenn es rückwirkend zählt (S26).
7. **Anfrage zurückziehen geht auch in der Nachfrist,** solange niemand geantwortet hat; „Doch nicht erledigt“ dagegen nur, solange das Spiel läuft (SPL-02).
8. **Zusätzlicher Wortlaut:** „Wer war dabei? (freiwillig)“ mit „Keine Angabe“, „Diese Person spielt nicht mehr mit.“ (der gewählte Zeuge ist inzwischen weg) und „Abbrechen“ beim Ablehnen.
9. **Datenschutzerklärung der Vereinsseite betroffen:** neu ist der Zeitpunkt des letzten Besuchs; `sebivtt/scpp-homepage#106` zieht das nach und prüft auch Anfragen und Gründe.
10. **Befunde der unabhängigen Prüfung:** Befund 1 (mittel): Der Name blieb nach dem Austritt stehen, siehe oben. Befund 2 (gering): Wartete ein Haken auf eine Sperre, konnte sein Bingo bei „Neu seit deinem letzten Besuch“ fehlen; seine Ankunft zählt jetzt ab dem Ende des Wartens. Befund 3 (gering): Eine beantwortete Anfrage konnte bei langsamem Netz wieder auftauchen. Befund 4 (gering): Entfernte standen noch bei „Wer war dabei?“ zur Auswahl.

## 2026-12-29 Gleichzeitig auf zwei Geräten: Brett ändern, verkleinern, starten (#58)

Klärung und Szenarien im Issue #58, das #95 aufgenommen hat.

### Von der KI entschieden (technisch)

1. **Wer eine Aufgabe ändert, sperrt kurz das Spiel** (`check_task_change`, Migration `20261229190000_lock_game_on_task_change.sql`). Verkleinern, Freifeld zuschalten und Starten laufen dadurch vor oder nach der Änderung, nie mittendrin: Die Aufgabe kommt noch mit, oder sie wird am neuen Stand geprüft und abgelehnt. Das berichtigt „Spiel starten (#6)“, Nr. 10: Gleichzeitiges Tauschen ließ sich doch nachstellen; das zuerst verteilte Brett bekam die alte Anordnung.
2. **Keine weitere Sperre** beim Tauschen oder Starten; diese eine genügt für beide Fälle. Dafür kann die Datenbank einen der beiden Vorgänge mit einem Fehler abbrechen, wenn sich Tauschen und Starten oder Verkleinern genau in der Mitte treffen (G10). Nichts geht verloren; noch einmal antippen genügt.
3. **Schon verirrte Aufgaben** legt die Migration unter „Nicht mehr auf dem Brett“, nur bei Spielen in Vorbereitung.

## 2026-12-29 Veröffentlichen endet rot statt still (#62)

Klärung im Issue #62.

### Von der KI entschieden (technisch)

1. **Lässt sich der neueste Stand von `main` nicht feststellen, endet „Veröffentlichen“ rot.** Übersprungen wird nur, wenn `main` nachweislich weiter ist. Ein grüner Lauf ohne Veröffentlichung sähe aus wie eine gelungene.
2. **Kein automatischer zweiter Versuch:** Der Fall ist selten; ein Neustart von Hand genügt (`docs/betrieb.md`, „Wenn etwas schiefgeht“).
3. **Der Test führt den Schritt aus,** mit nachgestelltem `git` und derselben Shell-Einstellung wie auf GitHub. Eine Suche nach Text in der Datei hätte den Fehler nicht gefunden.

## 2026-12-29 Kernabläufe auch mit Chromium prüfen (#90)

Klärung und Szenarien im Issue #90. Ergänzt 2026-12-03 „Vorklärung des Projekts“, „Technik“, Nr. 5.

### Von der KI entschieden (technisch)

1. **Wenige Rauchtests laufen zusätzlich mit Chromium** (der Browser-Technik von Chrome) in Android-Größe: anmelden, Spiel öffnen, abhaken und „Zurück“ vom Brett eines anderen. Ein Absturz, der nur in Chrome auftrat, war den Prüfungen entgangen. Alle anderen bleiben bei WebKit, weil Safari der Maßstab ist (NFA-01) und doppelte Läufe jede Prüfung deutlich verlängern würden.
2. **Welche das sind, steht am Test selbst,** mit der Markierung `@chromium`.

## 2026-12-29 Anleitung für den Urlaub (#69)

Klärung im Issue #69, das #71 (Datenvolumen) und die Prüfliste aus #68 aufgenommen hat. Umgesetzt in `docs/betrieb.md`.

**Von Sebastian entschieden** (29.12.2026, Protokoll in #69): „Bezahlte Stufe fest“. Die Stufe „Pro“ von Supabase ist damit für etwa zwei Monate fest eingeplant, zusammen rund 50 $, ohne Umbau an der App. Das ersetzt für diesen Urlaub „nur im Urlaubsmonat bei Bedarf“ aus 2026-12-03 „Vorklärung des Projekts“, Nr. 5. NFA-02 bleibt im Wortlaut unverändert. Zwei Monate werden es, weil Fotos und Videos erst 30 Tage nach Spielende gelöscht werden (dort Nr. 16). Termine und Handgriffe: `docs/betrieb.md`, „Bezahlte Stufe im Urlaubsmonat“.

### Von der KI entschieden

1. **Meldung zu einem fremden Paket:** Blockiert `npm audit` eine Fehlerbehebung, darf sie das betroffene Paket im selben Pull Request anheben oder auf eine behobene Fassung festlegen, mit Hinweis in der Beschreibung. Das ist eine Ausnahme von „ein Issue, ein Pull Request“. Die Prüfung selbst bleibt so streng wie bisher.
2. **Gibt es noch keine behobene Fassung,** legt die KI Sebastian den Einzelfall vor: Betrifft die Lücke die ausgelieferte App oder nur ein Werkzeug, und welche Möglichkeiten gibt es? Nur er entscheidet, in seinen Worten im Pull Request. Möglich sind: das Paket ersetzen oder entfernen, warten, oder mit seiner Zustimmung eine eng auf diese eine Meldung begrenzte Ausnahme. Ohne eines davon bleibt die Prüfung rot, und nichts wird veröffentlicht.
3. **Die Ausgabengrenze („Spend Cap“) bleibt eingeschaltet,** damit Datenvolumen und Speicher nichts über den festen Preis hinaus kosten. Dafür sperrt Supabase die App, wenn die Grenzen von „Pro“ dauerhaft überschritten sind. Nach der Schätzung reicht „Pro“ im Normalfall gut; bei vielen großen Videos kann es knapp werden, deshalb steht in `docs/betrieb.md`, ab wann Sebastian handelt.
4. **Zurücknehmen über „Revert“ auf GitHub** statt über Cloudflare: Es geht vom iPhone aus und läuft durch dieselben Prüfungen. Bei Cloudflare stehen auch die Vorschauen in der Liste der Fassungen; wer dort die falsche wählt, verbindet die echte App mit der Testdatenbank. Hat der Pull Request die Datenbank geändert, geht „Revert“ nicht, weil dann die schon eingespielte Migration fehlt.
5. **Bewusst nicht gebaut** (aus #71): kleine Vorschaubilder für Fotos im Verlauf und das Merken geladener Fotos auf dem Handy. Das Ansehen kostet deshalb auch mobiles Datenvolumen der Mitspieler, grob 0,4 MB je Foto.
6. **Datenschutzerklärung der Vereinsseite nicht betroffen:** Dienst, Ort und Frist bleiben gleich.
7. **Befunde der unabhängigen Prüfung:** Befund 1 (mittel): „Revert“ hätte auch bei einer Datenbankänderung erlaubt gewirkt, weil im selben Abschnitt immer „nicht betroffen“ zur Datenschutzerklärung steht. Befund 4 (mittel): Die Schätzung ließ große Videos aus der Mediathek weg. Die übrigen stehen im Pull Request.

## 2026-12-30 Schrift in den Feldern des Bretts (#86)

Klärung und Szenarien im Issue #86. Ausnahme von 2026-12-05 „Erscheinungsbild (#38)“, Nr. 5: In den Feldern des Bretts folgt die Schrift der Textgröße des iPhones nur, solange das Feld Platz hat. Karte und Fenster eines Felds folgen ihr weiter ganz.

### Von der KI entschieden

1. **Schrift und Zeichen als Anteil der Feldbreite begrenzt,** im Stylesheet (`src/index.css`, „Brett füllen“). Die Anteile sind so gewählt, dass Zeilen, Zeichen und Band zusammen immer ins Feld passen. Die Felder bleiben so groß wie bisher.
2. **Haken und Nachweis-Zeichen stehen in einer gemeinsamen Zeile oben.** Bisher standen die Zeichen unten, der Haken oben; beides zusammen ließ dem Text zu wenig Platz.
3. **Zeilen:** bis 4×4 vier, bei 5×5 vier und neben Zeichen oder „wartet“ drei, bei 6×6 und 7×7 bis zu drei.
4. **Kurze Stichwörter** (bis 8 Zeichen, höchstens zwei davon breit, also Großbuchstaben, Ziffern oder Emojis) stehen in größerer Schrift als lange. Nur so bleiben kurze auf einem normalen iPhone so groß wie bisher und passen alle 12 Zeichen ins Feld.
5. **Platz für den Trennstrich am Rand:** Safari rechnet ihn beim Umbrechen nicht mit, er würde sonst abgeschnitten. In einer vollen Reihe kann er deshalb auf dem Rahmen stehen; er bleibt sichtbar.
6. **Nachmessen für die wenigen übrigen Texte** (`src/pages/CellText.tsx`): Safari bricht ein Wort vor der ersten Trennstelle nicht um, auch wenn das Stück davor zu breit ist („Schwimm-bad“ bei 7×7), und viele Trennstellen brauchen zu viele Zeilen („Win-ter-wun-der“). Das Stylesheet allein erkennt das nicht. Solche Texte bekommen eine kleinere Schrift; reicht auch das nicht, wird ohne Trennstrich umgebrochen. Eine kleinere Schrift für alle langen Stichwörter hätte jedes davon schlechter lesbar gemacht. (Unabhängige Prüfung, Befunde 1 und 2, mittel.)

## 2026-12-30 Funkloch, obwohl das Handy „online“ meldet (#75)

Klärung und Szenarien im Issue #75. Ergänzt 2026-12-05 „Meine Spiele und Spiel anlegen (#32)“, Nr. 7.

### Von der KI entschieden (technisch)

1. **Woran die App ein Funkloch erkennt:** Reißt eine Abfrage an die Datenbank ab, liefert Supabase einen Fehler mit leerer Kennung; lehnt die Datenbank ab, steht dort immer eine Kennung wie „42501“. Danach richtet sich die Meldung (`src/lib/connectionRules.ts`), nicht nach dem Wortlaut des Fehlers, der je Browser anders ist.
2. **Vor jeder Abfrage prüft die App, ob die Anmeldung noch gilt** (`src/lib/session.ts`). Ist sie abgelaufen und lässt sich ohne Verbindung nicht erneuern, steht „Keine Verbindung“ da, und die Abfrage geht gar nicht erst unangemeldet hinaus.
3. **Erneuern über einen frischen Zugang mit demselben Speicher.** Die Bibliothek von Supabase merkt sich ein gescheitertes Erneuern 60 Sekunden lang und versucht es so lange nicht wieder. Ein frischer Zugang weiß davon nichts. Verworfen: die Seite neu laden (man stünde danach auf „Meine Spiele“, Eingetipptes wäre weg) und selbst erneuern mit anschließendem `setSession` (braucht eine zweite Anfrage; meldet man sich genau dabei ab, könnte die Anmeldung wieder auftauchen).
4. **Der frische Zugang versucht es nur einmal,** auch wenn der Server gestört ist (Antwort 5xx), damit die Meldung beim Wiederholen sofort kommt. Nach einem Funkloch nimmt die App ihn so lange zuerst, bis es wieder klappt: Die Bibliothek probiert es im Hintergrund selbst immer wieder, und ein Tipp hinge sonst bis zu 26 Sekunden daran (unabhängige Prüfung, Befund 1, mittel). Rund 26 Sekunden bis zur Meldung bleiben beim ersten Fehlschlag und bei jedem Start der App im Funkloch; Wartezeiten sind Thema von #83.
5. **Datenschutzerklärung der Vereinsseite nicht betroffen:** keine neuen Daten, Orte, Fristen oder Empfänger.

## 2026-12-30 Viele melden sich gleichzeitig an (#67)

Klärung und Szenarien im Issue #67, das #81 (Funkloch bei der Anmeldung) aufgenommen hat. Ergänzt 2026-12-04 „Anmeldung (#3)“, KI Nr. 7; die Meldung bei falschem Code lautet jetzt „Der Code stimmt nicht, ist abgelaufen oder wurde schon benutzt. Fordere einen neuen an.“

### Von der KI entschieden

1. **Eigene Meldung bei Andrang:** Ist die Stundengrenze für Mails oder die Grenze je Internet-Adresse erreicht, steht „Gerade melden sich viele gleichzeitig an. Versuch es in ein paar Minuten noch einmal.“, beim Verschicken wie beim Eingeben des Codes. Man bleibt auf der Seite, auf der man ist.
2. **Unterschieden am englischen Text von Supabase** (`src/lib/signInLimits.ts`), weil die Minute je Adresse und die Stundengrenze denselben Fehlercode haben. Kennt die App den Text nicht, gilt er als Andrang: So verspricht sie nie einen Code, der nicht kam. Ein Test fragt die echte lokale Supabase, damit eine Änderung des Texts auffällt.
3. **Ging in der letzten Minute schon ein Code an die Adresse, wechselt die App vom Mail-Feld trotzdem zu „Code eingeben“.** Die Restzeit bis zum nächsten Code nennt Supabase selbst; die App übernimmt sie, statt die Minute neu zu beginnen. „Gerade wurde schon ein Code verschickt …“ steht nur noch bei „Neuen Code schicken“.
4. **Ein verbrauchter Code wird nur ehrlich gemeldet.** Geht nach dem richtigen Code die Antwort verloren, kam die Anmeldung nie auf dem Handy an; es hilft nur ein neuer Code. Die App verschickt ihn nicht von selbst, weil das die Grenzen schneller aufbrauchen würde.
5. **Stundengrenze nur vorübergehend auf 100,** von Sebastian eingestellt: `docs/betrieb.md`, „Vor der Anreise“. Mehr verschickt Resend am Tag ohnehin nicht, und dauerhaft könnten Fremde damit viele Mails auslösen.
6. **Datenschutzerklärung der Vereinsseite nicht betroffen:** keine neuen Daten, Orte, Fristen oder Empfänger.

## 2026-12-30 Hinweis zum Home-Bildschirm (#73)

Klärung und Szenarien im Issue #73.

### Von der KI entschieden

1. **Als eingebauter Browser gilt auf iPhone und iPad:** eine Kennung ohne „Safari/“ oder mit dem Namen einer App, die Links selbst anzeigt (Facebook und Messenger mit „FBAN“ oder „FBAV“, Instagram, WhatsApp, Line, WeChat mit „MicroMessenger“, Snapchat, Telegram). Grund: Safari, Chrome und Firefox nennen auf dem iPhone „Safari/“ in ihrer Kennung; ein Fenster, das eine App selbst zeichnet, tut das ohne eigenes Zutun nicht. Die Namen fangen Apps ab, die „Safari/“ trotzdem ergänzen. Sie stehen in `src/lib/installRules.ts` und sind nicht mit den echten Apps geprüft.
2. **Was nicht erkannt wird:** Zeigt eine App den Link in dem Safari-Fenster, das Apple dafür anbietet, sieht das für die Seite aus wie Safari; dort erscheint die Karte. Es gibt nie eine Sperre und nie einen Fehler.
3. **Vom Home-Bildschirm gestartet** erkennt die App an `navigator.standalone`, und das zählt zuerst: Auch dort fehlt „Safari/“ in der Kennung.
4. **Im eingebauten Browser erscheint die Karte auch nach der Anmeldung nicht,** weil „Zum Home-Bildschirm“ dort meist fehlt. Der Hinweis auf Safari steht nur vor der Anmeldung.
5. **Schritte anders formuliert als in der Klärung:** Im Safari von iOS 27 gibt es unten keinen Teilen-Knopf mehr. „Teilen“ steckt im Menü neben der Adresse, „Zum Home-Bildschirm“ hinter „Mehr anzeigen“ (im Simulator nachgesehen). Der neue Wortlaut passt zu beiden Fassungen.
6. **Datenschutzerklärung der Vereinsseite nicht betroffen:** Gemerkt wird nur auf dem Gerät, dass der Hinweis geschlossen ist, ohne Personenbezug.
7. **Bei gesperrtem Gerätespeicher merkt sich die App eine geöffnete Einladung, solange sie offen ist,** damit „Link kopieren“ sie mitkopiert. Nebenbei führt auch die Anmeldung dann zurück zur Einladung, solange die Seite nicht neu lädt. (Unabhängige Prüfung, Befund 1, mittel.)

## 2026-12-30 Foto als Nachweis und Verlauf (#9)

NAW-01 und NAW-05 bekommen in `docs/anforderungen.md` die Sätze aus dem Issue #9 (von Sebastian am 04.12.2026 freigegeben, Frage 7 im „Protokoll der Klärung (04.12.2026)“ in #9). Klärung und Szenarien im Issue.

**Von Sebastian entschieden** (30.12.2026, „Mit löschen“, Frage 2 im Protokoll von `sebivtt/scpp-homepage#111`): Wird das Konto eines Erstellers gelöscht, verschwinden mit seinen Spielen auch die Fotos aller Mitspieler darin.

### Von der KI entschieden

1. **Datei im Speicher, Zuordnung in der Datenbank:** Der Speicher `evidence` ist nicht öffentlich. Welche Datei als Foto eines Felds gilt, steht in der Tabelle `evidence`, höchstens eine je Feld; ändern lässt sie sich nur über Funktionen. Der Haken kommt erst mit diesem Eintrag. Bricht das Hochladen vorher ab, bleibt das Feld offen.
2. **Nichts wird überschrieben:** Jedes Foto bekommt einen eigenen Dateinamen. Ersetzen legt eine neue Datei an und löscht danach die alte. Entfernt der Ersteller das Foto im selben Moment, zählt, was zuerst ankommt; der andere liest „Das Foto hat sich inzwischen geändert.“
3. **Die App räumt den Speicher auf:** Die Datenbank kann Dateien nicht selbst löschen. Scheitert das Löschen im Funkloch oder wird jemand entfernt, holt es die App beim nächsten Öffnen nach, bei der Person selbst oder beim Ersteller. Dateien aus gelöschten Konten und Spielen darf jede angemeldete App löschen, weil sonst niemand mehr da ist, der es dürfte; ansehen kann sie dabei niemand. Verworfen: ein eigener Dienst auf dem Server, der nachts aufräumt (mehr Technik und ein geheimer Schlüssel im Betrieb).
4. **Reste eines abgebrochenen Hochladens gelten erst nach einer Stunde als übrig.** Vorher könnte es ein Foto sein, das gerade noch hochlädt.
5. **Metadaten doppelt entfernt:** Beim Verkleinern wird das Bild neu gemalt, damit sind Ortsangaben weg. Safari schreibt danach einen eigenen Block mit Farbraum und Größe hinein; auch den entfernt die App.
6. **Links gelten eine Stunde, und Zwischenspeicher sollen Fotos nicht länger behalten.** Laut Anleitung von Supabase kann dessen Zwischenspeicher einen Link trotzdem noch nach dem Ablauf beantworten, solange die Datei besteht; wird sie gelöscht, ist sie auf der Stufe „Pro“ nach etwa einer Minute auch dort weg. Wer mitspielt und sich auskennt, kann sich an der App vorbei auch selbst einen länger gültigen Link machen; der Speicher prüft die Dauer nicht. Beides betrifft nur Fotos, die diese Person ohnehin ansehen und weitergeben konnte, und endet, sobald die Datei gelöscht ist.
7. **Wer bestätigt hat, sehen im Verlauf alle Mitspieler** (Wortlaut im Issue). Auf fremden Brettern bleibt der Name wie bisher verborgen („Bestätigung durch einen Mitspieler (#8)“, Nr. 2).
8. **Verlauf nach dem Neuladen:** so weit aufgeklappt wie vorher, höchstens 199 Einträge; „Mehr laden“ zeigt den Rest.
9. **Zusätzlicher Wortlaut:** „Das Foto hat sich inzwischen geändert.“, „Das Foto lädt gerade nicht.“ und nach dem Spielende der Knopf „Foto löschen“, weil „Doch nicht erledigt“ dann nicht mehr stimmt.
10. **Datenschutzerklärung der Vereinsseite:** Ihr Abschnitt „Bingo“ nennt Fotos, wer sie sieht, Ort, Dauer und Löschen schon (`sebivtt/scpp-homepage#111`); ein weiteres Issue ist nicht nötig.
11. **Befunde der unabhängigen Prüfung:** Befund 1 (mittel): Fotos im Verlauf blieben nach einem Funkloch oder nach über einer Stunde kaputt, bis man das Spiel neu öffnete; jetzt holt die App beim Zurückkehren neue Links. Befund 2 (mittel): Safari las ein Video als Foto. Befund 4 (gering): lange gültige Links, siehe Nr. 6. Befund 5 (gering): „Mehr laden“ während des Neuladens konnte Einträge verschlucken. Bewusst nicht behoben, Befund 3 (gering): Wer an der App vorbei die eigene Datei genau beim Eintragen löscht, hat ein erledigtes Feld ohne Foto. Das gelingt nur mit Absicht und bringt nicht mehr als ein schwarzes Bild.

## 2026-12-30 Video als Nachweis (#10)

NAW-02 und NAW-03 bekommen in `docs/anforderungen.md` den Wortlaut aus dem Issue #10 (von Sebastian am 04.12.2026 freigegeben, Frage 7 im „Protokoll der Klärung (04.12.2026)“ in #10). Klärung und Szenarien im Issue. Ergänzt „Foto als Nachweis und Verlauf (#9)“; was dort über Dateinamen, Aufräumen und Links steht, gilt auch für Videos.

**Von Sebastian entschieden** (30.12.2026, „Mit löschen“, wie bei #9): Wird das Konto eines Erstellers gelöscht, verschwinden mit seinen Spielen auch die Videos aller Mitspieler darin.

### Von der KI entschieden

1. **Eigener Speicher für Videos:** `evidence-videos` nimmt selbst nur MP4 und MOV bis 25 MB an. Im gemeinsamen Speicher hätte die Grenze für Fotos von 5 auf 25 MB steigen müssen. Das Vorschaubild liegt unter demselben Namen bei den Fotos; sehen und löschen darf es, wer das beim Video darf.
2. **Ortsangaben werden überschrieben, nicht herausgeschnitten:** Behalten wird nur, was zu Bild und Ton gehört; alles andere (Ort, Gerät, Zeitpunkt der Aufnahme, zusätzliche Spuren des iPhones) wird mit Nullen überschrieben. Bild und Ton bleiben Byte für Byte gleich. Lässt sich der Aufbau eines Videos nicht sicher lesen, nimmt die App es nicht an, statt Ortsangaben zu riskieren. Verworfen: das Video im Browser neu berechnen (langsam und auf dem iPhone unsicher, „Technik“ Nr. 6).
3. **Kein neues Paket:** Aufnehmen, Vorschaubild und Fortschritt kann der Browser selbst.
4. **Aufnahme nur als MP4,** weil das iPhone dieses Format sicher abspielt. Kann ein Browser das nicht aufnehmen, sagt die App es und verweist auf die Mediathek.
5. **Kamera wechseln nur vor der Aufnahme;** mittendrin bräche sie ab.
6. **Bis 30,5 Sekunden gelten als 30,** weil auf 30 Sekunden gekürzte Videos oft ein paar Bilder länger sind. Angezeigt wird dann „0:30“.
7. **Die Länge steht in der Datenbank,** wie die App sie meldet; geprüft ist dort nur, dass sie höchstens 30 ist (Protokoll vom 04.12.2026 in #10).
8. **„Video ersetzen“ zeigt erst danach „Video aufnehmen“ und „Aus Mediathek wählen“,** damit die Karte eines erledigten Felds übersichtlich bleibt.
9. **Zusätzlicher Wortlaut:** „Das Video hat sich inzwischen geändert.“, „Das Video lädt gerade nicht.“, „Dieses Video lässt sich hier nicht verwenden. Nimm es hier auf.“, „Hier lässt sich gerade kein Video aufnehmen. Wähle eins aus der Mediathek.“ und nach dem Spielende der Knopf „Video löschen“.
10. **Datenschutzerklärung der Vereinsseite:** Ihr Abschnitt „Bingo“ nennt Videos schon (`sebivtt/scpp-homepage#111`); ein weiteres Issue ist nicht nötig.
11. **Ein gescheitertes Video bleibt, solange das Spiel offen ist:** Die Karte zeigt dann „Nochmal hochladen“. Schließt man die App oder das Spiel, ist eine Aufnahme aus der App weg; das löst erst die Warteschlange (#41).
12. **Befunde der unabhängigen Prüfung:** Befund 1 (mittel): Eine Aufnahme war nach gescheitertem Hochladen verloren, siehe Nr. 11. Befund 2 (mittel): Eine abgebrochene Dateiauswahl oder Escape bei der Aufnahme schloss die ganze Karte, auch bei Fotos. Befund 3 (gering): Unbekannte Blöcke in der Beschreibung eines Videos blieben stehen; jetzt bleibt auch dort nur Bekanntes. Befund 4 (gering, vermutet): Das iPhone zeigt vor dem Abspielen der eigenen Aufnahme wohl eine leere Fläche; mit dem üblichen Kniff behoben, auf dem iPhone anzusehen.
13. **Was GitHub bei Videos nicht prüft:** Der Safari-Testbrowser auf GitHub (Linux) kann das Videoformat des iPhones weder aufnehmen noch abspielen. Aufnehmen, Hochladen, Vorschaubild und Abspielen prüft dort deshalb Chromium; die Tests mit Videos aus der Mediathek werden dort übersprungen und laufen nur auf dem Mac. Wer etwas an Videos ändert, lässt vorher `npx playwright test tests/e2e/video.spec.ts --project=iphone-webkit` auf dem Mac laufen.

## 2026-12-30 Abhaken bei mehreren erlaubten Nachweisen (#50)

Klärung und Szenarien im Issue #50. Ergänzt „Bestätigung durch einen Mitspieler (#8)“, „Foto als Nachweis und Verlauf (#9)“ und „Video als Nachweis (#10)“; was dort steht, gilt auch, wenn ein Feld mehrere Nachweise erlaubt.

**Von Sebastian entschieden:** Einer der erlaubten Nachweise genügt, und ein Foto zieht eine wartende Anfrage zurück (05.12.2026, Protokoll in #32, Fragen 1 und 3). Dann zählt der Zeitpunkt des Fotos, nicht der Anfrage (30.12.2026, Protokoll in #50, Frage 3).

### Von der KI entschieden

1. **Ein erledigtes Feld hat genau einen Weg.** In der Datenbank gibt es dazu nie zugleich ein Foto oder Video und eine Anfrage. Ein Foto oder Video löscht deshalb auch eine Ablehnung samt Grund, und wer um Bestätigung bitten oder eine Bestätigung zurücknehmen will, während auf dem zweiten Handy schon ein Foto da ist, wird abgelehnt.
2. **Foto und Video lassen sich nicht gegeneinander tauschen;** das prüft auch die Datenbank. Der Weg ist „Doch nicht erledigt“ und dann neu.
3. **Die Karte zeigt oben den Stand, darunter die Knöpfe** in der Reihenfolge Foto, Video, Bestätigung. Während ein Foto oder Video hochlädt, steht dort der Fortschritt; die Knöpfe zur Bestätigung bleiben.
4. **Beim Entfernen merkt sich die Datenbank, ob es ein Foto oder Video war** (`evidence.was_video`), damit „Tom hat dein Foto entfernt.“ stimmt, wenn das Feld beides erlaubt. Sehen kann das nur, wer es hochgeladen hat.
5. **Zweites Handy:** Hat sich der Stand dort geändert, lesen Betroffene die vorhandenen Sätze „Das Foto hat sich inzwischen geändert.“ bzw. „Das Video hat sich inzwischen geändert.“, und die Karte lädt neu.
6. **Datenschutzerklärung der Vereinsseite nicht betroffen:** keine neuen Orte, Fristen oder Empfänger; Nr. 4 sagt nur etwas über ein Foto oder Video, das die Person selbst hochgeladen hat.
7. **Befunde der unabhängigen Prüfung:** Befund 1 (mittel): Scheiterte erst ein Video und dann ein Foto, war die Aufnahme verloren; jetzt bleibt „Nochmal hochladen“. Das gilt nun auch, wenn die App danach ein anderes Video ablehnt, etwa weil es zu lang ist. Befund 2 (gering): Hatte sich der Stand auf dem zweiten Handy geändert, verschwand die Meldung zu „Doch nicht erledigt“ sofort wieder.

## 2026-12-30 Ohne Netz: App öffnen mit letztem Stand (#40)

Teil 1 von OFF-01; Klärung und Szenarien im Issue #40, die Warteschlange folgt mit #41. Beantwortet die in „Technisches Grundgerüst“ (Nr. 2) offen gelassene Frage nach einem Zusatzpaket und ergänzt „Funkloch, obwohl das Handy ‚online‘ meldet (#75)“.

### Von der KI entschieden

1. **Kein Zusatzpaket:** Der Service Worker (der Teil, der die App ohne Netz startet) bleibt von Hand geschrieben; beim Bauen wird nur die Liste der Dateien eingetragen. Die Seite kommt zuerst aus dem Netz; ist sie samt ihren Programmdateien nach 4 Sekunden nicht da, kommt sie vom Handy. So bleibt keine alte Fassung hängen, und eine halb geladene neue zeigt keine leere Seite. Bei sehr schwachem Netz kommt eine neue Fassung deshalb erst ein Öffnen später.
2. **Spielstände liegen in `localStorage`** (kleiner Speicher im Browser), je Seite ein zusammenhängender Stand mit einem Zeitpunkt; alle zusammen gehören genau einem Konto. Verworfen für diesen Teil: IndexedDB (größerer Speicher, umständlicher); für wartende Fotos und Videos (#41) wird er vermutlich gebraucht.
3. **„Meine Spiele“ lädt im Hintergrund alle Spiele** samt den Brettern der anderen, damit ohne Netz auch zu sehen ist, was man nicht geöffnet hatte. Das offene Spiel wird nach jeder eigenen Änderung, beim Zurückkehren und wenn das Netz zurück ist neu gespeichert.
4. **Funkloch trotz „online“:** Kommt nichts an, springt der gespeicherte Stand nach 5 Sekunden ein; danach wartet die App nicht noch einmal, solange kein Netz da ist. Beim Öffnen sind es mit Nr. 1 höchstens rund 9 Sekunden. Kommt die Antwort doch noch, erscheint sie, und der Hinweis verschwindet. Ob das Netz zurück ist, prüft die App alle 15 Sekunden, bei der Meldung des Geräts und beim Zurückkehren; erst nach einer gelungenen Probe verschwindet der Hinweis.
5. **Abgelaufene Anmeldung ohne Netz:** Die App startet trotzdem gleich mit dem gespeicherten Stand; Daten vom Server gibt es damit keine. Abmelden löscht den Stand und die Anmeldung sofort, auch ohne Netz.
6. **Kehrt man ohne Netz in ein offenes Spiel zurück,** bleibt wie bisher die Meldung mit „Nochmal versuchen“, zusätzlich erscheint der Hinweis.
7. **Entfernt, während man ohne Netz war (G35):** Die neue Datenbankfunktion `was_removed` sagt nur der Person selbst, ob sie entfernt wurde. Die Meldung steht mit dem Titel des Spiels auf „Meine Spiele“. Wer selbst ausgetreten ist oder wessen Spiel gelöscht wurde, bekommt keine.
8. **Neue Fassung auch beim Zurückkehren (S50):** Das iPhone hält Apps oft tagelang im Hintergrund, ohne sie neu zu öffnen. Deshalb sieht die App beim Zurückkehren nach einer neuen Fassung und lädt sich beim nächsten Zurückkehren auf „Meine Spiele“ neu; auf anderen Seiten nicht, damit nichts Eingetipptes verloren geht.
9. **„Neu seit deinem letzten Besuch“** zeigt ohne Netz den gespeicherten Stand und vermerkt keinen Besuch.
10. **Datenschutzerklärung der Vereinsseite nicht betroffen:** Ihr Abschnitt „Bingo“ nennt den Zwischenspeicher im Browser für das Spielen ohne Netz schon; `was_removed` sagt der Person nichts, was sie nicht schon über den Einladungscode erfuhr.
11. **Befunde der unabhängigen Prüfung,** alle „mittel“ und behoben: Befund 1: Bei langsamem Netz (Antwort nach mehr als 5 Sekunden) kam der neue Stand nie an. Befund 2: Was man beim Zurückkehren in ein offenes Spiel sah, wurde nicht gespeichert. Befund 3: Vor dem Start fehlten nach einem Funkloch neue Mitspieler. Befund 4: Im Funkloch wartete jede Seite erneut 5 Sekunden. Befund 5: Riss das Netz mitten im Laden einer neuen Fassung ab, blieb die Seite leer. Befund 6: Eine beim Veröffentlichen fehlende Datei konnte die App dauerhaft leer lassen. Befund 7: Eine überholte Antwort konnte den gespeicherten eigenen Haken verschlucken. Befund 8: „Du wurdest aus diesem Spiel entfernt.“ konnte doppelt dastehen.

## 2026-12-30 Ohne Netz: Warteschlange für Haken, Fotos, Videos und Anfragen (#41)

Teil 2 von OFF-01; Klärung und Szenarien im Issue #41. OFF-01 lautet in `docs/anforderungen.md` jetzt so, wie Sebastian es am 04.12.2026 freigegeben hat (Text von #41). Löst Nr. 11 von „Video als Nachweis (#10)“ für den Fall ohne Netz ab und bestätigt die Vermutung in Nr. 2 von „Ohne Netz: App öffnen mit letztem Stand (#40)“.

### Von der KI entschieden

1. **Einträge und Dateien liegen in IndexedDB** (großer Speicher des Browsers), weil Videos nicht in den kleinen aus #40 passen. Kein Zusatzpaket.
2. **Feste Kennung je Eintrag,** bei Foto und Video zugleich der Dateiname. Geht nur die Antwort verloren, sendet die App dasselbe noch einmal, und der Server trägt es trotzdem nur einmal ein.
3. **Ein Sendeweg für sofort und später:** Auch mit Netz liegt ein neuer Eintrag schon vor dem Senden auf dem Handy, ohne dass man es sieht. Reißt das Netz ab oder geht die App zu, geht er beim nächsten Mal hinaus.
4. **Nur Neues wartet.** Einen schon gesendeten Nachweis ersetzen, zurücknehmen, bestätigen und alles Übrige geht weiter nur mit Netz.
5. **Es zählt immer der Zeitpunkt des Tippens,** auch wenn sofort gesendet wird und bei „Nochmal hochladen“. Vorher zählte bei Foto und Video, wann das Hochladen fertig war.
6. **Nachfrist:** Die Datenbank nimmt bis 12:00 Uhr am Folgetag an, was laut Handy zwischen Start und Ende gemacht wurde. Der Speicher kennt diesen Zeitpunkt nicht und nimmt in der Nachfrist Dateien zu eigenen Feldern an; als Beweis gelten sie erst, wenn die Datenbank zustimmt, und bis dahin sieht sie niemand.
7. **Störung beim Server, obwohl Netz da ist:** Beim Tippen bleibt es bei der bisherigen Meldung. Aus der Warteschlange versucht die App es alle 30 Sekunden wieder und sagt es ab dem zweiten Fehlschlag. Kommt beim Hochladen 30 Sekunden lang nichts voran, gilt das Netz als weg.
8. **Bitte, die Warteschlange zu behalten** (`navigator.storage.persist()`): erst, wenn wirklich etwas wartet.
9. **Beendet der Server die Anmeldung,** bleibt die Warteschlange für dasselbe Konto liegen. Meldet sich ein anderes Konto an, wird sie gelöscht.
10. **Spielt der genannte Zeuge nicht mehr mit,** geht die Anfrage ohne ihn hinaus, statt liegen zu bleiben.
11. **„In Fotos sichern“ öffnet das Teilen-Menü des Geräts;** direkt in die Mediathek darf eine Web-App nicht schreiben. Ohne dieses Menü (am Computer) wird die Datei heruntergeladen, und die Meldung bleibt bis „Verwerfen“.
12. **Zusätzlicher Wortlaut:** „Du spielst hier nicht mehr mit. ‚…‘ wurde nicht gesendet.“ (ausgetreten oder Spiel gelöscht), „Verstanden“ bei Haken und Anfragen, weil es dort nichts zu sichern gibt, „Das Feld ist schon erledigt.“ und beim Abmelden ein Satz zu Fotos und Videos, die noch nicht gesichert sind.
13. **Datenschutzerklärung der Vereinsseite betroffen:** Fotos und Videos liegen jetzt bis zum Senden auf dem Handy, nicht Angenommenes bis zum Sichern oder Verwerfen. Das zieht `sebivtt/scpp-homepage#136` nach.
14. **Bekannte Grenze:** Kam ein Eintrag beim Server an und ging nur die Antwort verloren, weiß die App das nicht. Tippt man genau dann „Nicht senden“, bleibt er gesendet; nach dem nächsten Laden zeigt das Feld ihn, und mit Netz lässt er sich zurücknehmen. Ersetzt man ihn, gilt das neue Foto oder Video; nur nach dem Spielende bleibt es beim ersten, weil Ersetzen dann nicht mehr geht.
15. **Befunde der unabhängigen Prüfung:** Befund 1 (mittel): War ein Foto nach dem Ende entfernt worden, nahm die Datenbank in der Nachfrist für das erledigte Feld eine Anfrage an; bestätigt, hätte sie den Zeitpunkt vorverlegt. Befund 2 (mittel): War ein ersetztes Foto doch schon angekommen, galt es weiter, und das neue wurde als „schon erledigt“ abgelehnt. Befund 4 (gering): Ein Foto, das beim Abmelden gerade gespeichert wurde, blieb auf dem Handy. Befund 5 (gering): Zu einem Feld konnten eine Anfrage und ein Foto zugleich warten. Alle vier behoben. Befund 3 (gering) ist die Grenze in Nr. 14.

## 2026-12-30 Fotos und Videos sichern (#42)

Teil 1 von NAW-06; Klärung in #12, Szenarien im Issue #42. NAW-06 selbst wird in `docs/anforderungen.md` erst mit #115 ergänzt, weil der freigegebene Text alle Teile beschreibt. Ergänzt „Foto als Nachweis und Verlauf (#9)“ und „Video als Nachweis (#10)“ und nutzt das Teilen-Menü aus „Ohne Netz: Warteschlange … (#41)“, Nr. 11, mit.

### Von der KI entschieden

1. **Keine neuen Rechte, keine Änderung an der Datenbank:** Gesichert wird über dieselben befristeten Links wie beim Ansehen. Wer etwas nicht sehen darf, kann es auch nicht sichern.
2. **Ein Foto lädt schon beim Öffnen, ein Video erst beim Tippen auf „Sichern“.** Das iPhone öffnet das Teilen-Menü nur kurz nach einem Tipp; bei Fotos ist die Datei dann schon da. Ein Video vorab zu laden, kostete bei jedem Ansehen das doppelte Datenvolumen (`docs/betrieb.md`, „Bezahlte Stufe im Urlaubsmonat“).
3. **Dauert das Laden zu lange,** steht da „Fertig geladen. Tipp noch einmal auf ‚Sichern‘.“; der zweite Tipp lädt nichts mehr. Das trifft vor allem Pakete und große Videos bei schwachem Netz.
4. **„Meine Fotos und Videos sichern“ steht oben im Verlauf,** nicht unter den Einträgen: Mit vielen Fotos müsste man sonst sehr weit scrollen. Ein Tipp klappt die Pakete darunter auf.
5. **Älteste zuerst:** Ein neues Foto kommt hinten dazu und verschiebt kein Paket, das man schon gesichert hat. Welche Pakete schon gesichert sind, merkt sich die App nicht; das Gerät sagt ihr nicht, was man im Teilen-Menü gewählt hat. Bekannte Grenze: Fällt bei mehr als 20 Stück zwischen zwei Paketen ein Foto weg (gelöscht oder vom Ersteller entfernt), rückt das erste des nächsten Pakets nach vorn. Dann am besten alle Pakete noch einmal sichern; lieber doppelt als eines zu wenig.
6. **Lädt eine Datei eines Pakets nicht, wird das ganze Paket nicht geteilt,** damit nichts unbemerkt fehlt. Was schon geladen ist, bleibt bis zum nächsten Tipp. Hat der Ersteller inzwischen ein Foto entfernt, sieht die App nach, und der nächste Tipp sichert die übrigen.
7. **Android:** Chrome nimmt im Teilen-Menü nach dem Wissen der KI höchstens 10 Dateien auf einmal (nicht auf einem echten Gerät nachgestellt). Lehnt es ein Paket ab, lädt die App die Dateien stattdessen herunter. Am Computer ohne Teilen-Menü ebenso.
8. **Dateinamen** wie `pisten-bingo-3.jpg`, ohne Namen von Spiel oder Person.
9. **Zusätzlicher Wortlaut:** „Paket 1 wird geladen … 3 von 20“, „Foto wird geladen …“, „Video wird geladen … 40 %“, „Paket 1 konnte nicht gesichert werden. Versuch es noch einmal.“ und der Satz aus Nr. 3. Bei einem einzigen Foto steht nur „1 Foto.“
10. **Datenschutzerklärung der Vereinsseite nicht betroffen:** keine neuen Daten, Orte, Fristen oder Empfänger; wer sichert, konnte das Foto oder Video schon sehen.
11. **Bekannte Grenze:** Ein Paket aus 20 großen Videos aus der Mediathek kann bis zu 500 MB haben und den Arbeitsspeicher eines iPhones überfordern. Dann hilft, die Videos einzeln zu sichern. Wahrscheinlich ist das nicht: In der App aufgenommene Videos haben höchstens rund 6 MB.
12. **Paket `ws` angehoben** auf 8.23.4 (Festlegung in `package.json`, „Betrieb (#2, #21)“, Nr. 8), weil am 30.12.2026 neue Sicherheitslücken in der bisherigen Fassung bekannt waren. Es steckt nur im Werkzeug `wrangler`, nicht in der App. Grundlage: „Anleitung für den Urlaub (#69)“, Nr. 1.
13. **Befunde der unabhängigen Prüfung:** Befund 1 (mittel): Riss das Netz ab, bevor ein Video spielte, schloss sich sein Fenster beim Sichern ohne Meldung. Befund 2 (mittel): Kam im Funkloch gar nichts an, blieb „Paket 1 wird geladen …“ endlos stehen; jetzt kommt nach 10 Sekunden die Meldung. Beide behoben. Befund 3 (gering) ist die Grenze in Nr. 5.

## 2026-12-31 Fotos und Videos löschen (#43)

Teil 2 von NAW-06; Klärung in #12, Szenarien im Issue #43. NAW-06 selbst wird in `docs/anforderungen.md` erst mit #115 ergänzt. Ergänzt „Foto als Nachweis und Verlauf (#9)“, Nr. 3: Einen nächtlichen Ablauf gibt es jetzt doch, aber ohne den geheimen Schlüssel, wegen dem er dort verworfen wurde.

### Von der KI entschieden

1. **Der Ablauf läuft nachts auf GitHub** (`.github/workflows/loeschen.yml`), wie das Veröffentlichen, mit den vorhandenen Geheimnissen; Sebastian muss nichts einrichten. Verworfen: ein Programm bei Supabase (müsste eigens eingerichtet und überwacht werden) und das Löschen allein durch die App (nach dem Urlaub öffnet sie vielleicht niemand mehr).
2. **Kein geheimer Supabase-Schlüssel:** Er dürfte alles. Stattdessen darf jeder, auch ohne Anmeldung, Dateien löschen, deren Frist um ist und die nicht mehr als Beweis gelten, und nur die. Ansehen oder auflisten kann er sie nicht. Schaden kann das nicht: Sie müssen ohnehin weg.
3. **Erst sperren, dann löschen:** Die Datenbank nimmt den Beweisen zuerst die Datei, dann löscht der Ablauf sie aus dem Speicher. Bleibt etwas liegen, kann es niemand mehr über die App oder einen neuen Link ansehen, und die nächste Nacht löscht es. Nur ein schon geholter Link gilt so lange weiter, höchstens etwa eine Stunde (Ausnahme: #9, Nr. 6).
4. **Die Frist steht nur in der Datenbank** (`evidence_last_day`): 30 Tage ab dem Tag des Spielendes nach deutscher Zeit. Die App zeigt das Datum nur an. Zwischen Mitternacht und dem Ablauf fehlt der Hinweis schon, die Fotos sind noch da; fällt der Ablauf aus, bis zur nächsten Nacht.
5. **Gelöscht wird alles, was zu dem Spiel im Speicher liegt,** auch Reste, etwa von Entfernten.
6. **„Foto nach 30 Tagen gelöscht“ sehen alle Mitspieler.** Was jemand selbst gelöscht oder der Ersteller vorher entfernt hat, zählt nicht dazu; dort bleibt alles wie bisher.
7. **Scheitert der Ablauf, legt er ein Issue an und weist es Sebastian zu;** GitHub schickt dazu eine Mail. Die übliche Mail zu einem roten nächtlichen Lauf geht an das Konto, das den Zeitplan zuletzt geändert hat, und die Commits der KI gehören zu keinem Konto. In mehreren Nächten kommt ein Kommentar dazu statt eines neuen Issues. Issue und Protokoll sind öffentlich: Das Protokoll nennt Anzahlen und bei einem Fehler die Meldung der Datenbank samt Adresse ihres Servers, nie Zugangsdaten.
8. **Datenschutzerklärung der Vereinsseite:** kein weiteres Issue. Ihr Abschnitt „Bingo“ nennt Dauer und Löschen schon („Foto als Nachweis und Verlauf (#9)“, Nr. 10), und neue Daten, Orte oder Empfänger kommen nicht dazu.
9. **Befunde der unabhängigen Prüfung:** Befund 1 (gering): Das Protokoll nannte bei jedem Lauf die Adresse des Datenbankservers, obwohl hier „nur Anzahlen“ stand. Behoben; sie steht nur noch bei einem Fehler darin.

## 2026-12-31 Erinnerungsmails (#115)

Teil 3 von NAW-06; Klärung in #12, Szenarien im Issue #115. NAW-06 bekommt in `docs/anforderungen.md` die Sätze aus dem Issue (von Sebastian am 04.12.2026 freigegeben, Nr. 5 im „Protokoll der Klärung (04.12.2026)“ in #12); sie beschreiben auch #42 und #43. Glossar um „Erinnerung“ ergänzt. Einrichten und Betrieb: `docs/betrieb.md`, Schritt E und „Erinnerungsmails“.

### Von der KI entschieden

1. **Der Versand läuft bei Supabase in Frankfurt** (Programm `supabase/functions/send-reminders`), jeden Mittag gestartet von der Datenbank selbst. Grund: Er braucht Mail-Adressen, und für GitHub wurde kein Vertrag zur Auftragsverarbeitung gefunden; Sebastian hat deshalb bei der Sicherung (#23) am 30.12.2026 „Bei Supabase selbst“ gewählt. Der erste Entwurf dieses Pull Requests verschickte über GitHub und wurde deswegen verworfen.
2. **GitHub sieht nur nach,** wann der letzte Lauf war und ob er gelang (`last_run`, für alle abfragbar, ohne Personendaten), wie es #116 für die Sicherung vorsieht. Scheitert es, kommt ein Issue wie bei #43, Nr. 7.
3. **Starten lässt sich das Programm nur mit einem eigenen Geheimnis,** nicht mit einem Schlüssel der App oder dem allgemeinen geheimen Schlüssel. Adresse und Geheimnis liegen verschlüsselt in der echten Datenbank (Vault). Fehlen sie, passiert nichts: So bekommt die Testdatenbank dieselben Änderungen und verschickt trotzdem nie eine Mail.
4. **Sebastian setzt das Programm im Dashboard ein,** aus demselben Grund wie in #23 („Protokoll der Klärung (30.12.2026)“, Nr. 5). Deshalb ist es eine einzelne Datei ohne Pakete. Nachteil: nach jeder Änderung ein Handgriff.
5. **Ein dritter Schlüssel bei Resend** (`bingo-erinnerungen`), weil Resend vorhandene nicht noch einmal anzeigt; so lässt er sich auch einzeln sperren. Ergänzt „Mailversand (#22)“, KI Nr. 2. Der Mailversand von Supabase kann nur Anmelde-Mails.
6. **Zwei Starts am Tag,** weil die Datenbank in Weltzeit rechnet: Einer liegt im Winter wie im Sommer kurz nach 12:00 Uhr, wenn die Nachfrist endet, der andere holt nach oder verschickt noch nichts.
7. **Wer welche Mail bekommt, entscheidet die Datenbank** (`due_reminders`), mit denselben Regeln für Nachfrist, Frist und Gewinner wie die App. Über die App kommt niemand an diese Liste, denn sie enthält Mail-Adressen.
8. **Einmal je Spiel, Person und Mail:** Eine Tabelle (`reminder_mails`) merkt sich jede angenommene Mail, ohne Adresse und Inhalt. Sie verschwindet mit dem Mitspieler oder dem Spiel. Geht nur die Antwort von Resend verloren, verhindert ein Kennzeichen an der Mail beim nächsten Lauf eine zweite; Resend merkt es sich 24 Stunden.
9. **Nach einem Ausfall** kommt Mail 1 später, aber nicht mehr, wenn schon Mail 2 dran ist. Mail 2 kommt bis zum Tag vor dem letzten und nennt dann die richtige Zahl („Noch 5 Tage“).
10. **Höchstens 60 Erinnerungen am Tag,** das Dringendste zuerst, mit einer halben Sekunde Pause dazwischen: Resend verschickt kostenlos 100 Mails am Tag und nimmt nur wenige je Sekunde an, und ohne Anmelde-Mail kommt niemand in die App.
11. **„Zum Spiel“ öffnet das Spiel direkt** (`/spiel/<Kennung>`), bei Bedarf nach der Anmeldung; bisher hatten Spiele keine eigene Adresse. Der Link allein zeigt niemandem etwas. Auf dem iPhone öffnet er Safari, nicht die App auf dem Home-Bildschirm.
12. **Eine Mail je Person,** damit niemand die Adressen der anderen sieht. Aussehen wie die Anmelde-Mail, mit „Hallo!“ davor.
13. **Datenschutzerklärung der Vereinsseite:** Sie nennt die Erinnerungsmails über Resend schon, aber nicht, dass Spieltitel und Gewinner darin stehen und dass Bingo sich verschickte Erinnerungen merkt. Dafür gibt es ein Issue in `sebivtt/scpp-homepage` (Link im Issue #115).
14. **Befunde der ersten unabhängigen Prüfung,** alle behoben: Befund 1 (mittel): Ein Gewinner ohne Anzeigenamen (nur an der App vorbei möglich) hätte den Versand für alle Spiele gestoppt. Befund 2 (mittel): Ein alter, nie eingelöster Link zum Spiel verdrängte eine neue Einladung; jetzt gilt der zuletzt geöffnete Link. Befund 3 (gering): Riss bei einer Mail die Verbindung ab, warteten auch die übrigen; jetzt hört das Programm erst nach drei Versuchen ohne Antwort auf. Befund 4 (gering): zwei veraltete Verweise in der Doku. Befund 5 (gering, vermutet): Kennt Resend eine Mail schon mit anderem Inhalt („Noch 7 Tage“ statt „Noch 6 Tage“), gilt sie als verschickt.
15. **Befunde der zweiten unabhängigen Prüfung** (nach dem Umbau zu Supabase), alle behoben: Befund 1 (mittel): Das Nachsehen auf GitHub blieb im Winter grün, wenn nur der zweite, entscheidende Lauf ausfiel. Befund 2 (mittel): Die Anleitung sagte nicht, dass die Datenschutzerklärung vor den ersten Mails ergänzt sein muss. Befund 3 (gering): Eine kurze Überlastung bei Resend beendete den ganzen Lauf; jetzt wartet das Programm kurz und versucht es noch einmal. Befunde 4 und 5 (gering): Uhrzeit und Fehlersuche in der Anleitung. Befund 6 (gering): Die Beschreibung des Pull Requests war noch nicht nachgezogen.

## 2026-12-31 Sicherung der Spielstände (#23)

Teil 1 der Sicherung für NFA-03: Programm und Zurückspielen, nur lokal und mit erfundenen Konten. Der nächtliche Betrieb mit Cloudflare folgt in #116. Klärung und Szenarien im Issue #23. Führt „Betrieb (#2, #21)“, Sebastian Nr. 4, aus. Glossar um „Sicherung“ ergänzt. Anleitung: `docs/betrieb.md`, „Sicherung zurückspielen“.

### Von Sebastian entschieden

1. **Die Sicherung entsteht bei Supabase selbst** (30.12.2026, „Bei Supabase selbst“, Protokoll in #23), nicht über GitHub: Sie enthält Mail-Adressen, und für GitHub wurde kein Vertrag zur Auftragsverarbeitung gefunden.

### Von der KI entschieden

1. **Eine Abfrage für alles** (`create_backup` in der Datenbank): So zeigt die Sicherung genau einen Augenblick, auch wenn gerade jemand abhakt. Das Programm `supabase/functions/create-backup` packt das Ergebnis in eine Datei, legt sie ab, liest sie wieder und vergleicht. Erst dann gilt sie als gelungen.
2. **Je Konto nur Kennung, Mail-Adresse und ob sie bestätigt ist.** IP-Adresse, Browser, Anmeldungen und Codes fehlen, weil sie zum Wiederherstellen nicht nötig sind und die Datenschutzerklärung sie bei der Sicherung nicht nennt.
3. **Drei Tabellen fehlen mit Absicht:** der letzte Besuch (dient nur „Neu seit deinem letzten Besuch“; nach dem Zurückspielen beginnt das von vorn), Fehlversuche mit Codes und wann die Programme zuletzt liefen. Kommt eine neue Tabelle dazu, verlangt ein Test eine Entscheidung. Welche Erinnerungsmails schon hinausgingen, ist dabei, sonst kämen sie doppelt.
4. **Starten nur mit einem eigenen Geheimnis,** wie bei den Erinnerungsmails (#115, KI Nr. 3).
5. **Bis #116 legt das Programm nur auf dem eigenen Rechner ab** und lehnt jede Adresse im Internet ab. Grund: Die nachgestellte Ablage kennt keine Anmeldung; so können keine echten Daten versehentlich hinausgehen.
6. **Zurückgespielt wird vom Mac aus,** in einem Zug: Scheitert etwas, bleibt die Datenbank, wie sie war. Steht dort schon etwas, geht es nur mit dem ausdrücklichen Zusatz `--ersetzen`. Den gibt es, weil im Ernstfall die echte Datenbank selten ganz leer ist. Nicht gewählt: ein Knopf oder eine Funktion in der Datenbank, denn damit ließe sich dort alles auf einmal löschen.
7. **Wohin eine Sicherung darf, prüft das Programm:** eine echte nur in das Projekt, aus dem sie stammt, also nie in die Testdatenbank oder auf den Mac; eine lokale nur in eine lokale Datenbank. Nachteil: Gibt es das echte Projekt nicht mehr, braucht es eine Änderung am Programm.
8. **Alle melden sich danach neu an.** Wer in dem Augenblick angemeldet ist, kann mit seiner alten Anmeldung noch höchstens eine Stunde weiterspielen; so lange gilt der Ausweis, den die App vorzeigt, ohne dass die Datenbank nachsieht.
9. **Der Probelauf startet eine zweite, leere Datenbank** neben der üblichen und läuft bei jedem Pull Request mit. Das kostet auf GitHub etwas Zeit, zeigt aber jedes Mal, dass sich eine Sicherung wirklich zurückspielen lässt.
10. **Die Datenmenge passt** (lokal in der Umgebung von Supabase gemessen): Fünf volle 7×7-Spiele mit je 30 Personen brauchen etwa 0,2 Sekunden Rechenzeit (erlaubt sind 2) und zusammen mit der Umgebung selbst 160 MB Speicher (erlaubt sind 256). Zwanzig solche Spiele brauchten 0,3 Sekunden, kamen aber mit 262 MB bei mehreren Läufen hintereinander an die Grenze beim Speicher. Für den Urlaub reicht das weit; danach mit #70 im Blick behalten.
11. **Echtheit der Datenbank:** Beim Zurückspielen ins Internet prüft das Programm das Zertifikat (den Ausweis des Rechners) von Supabase; die beiden Stammzertifikate dafür stammen aus dem Werkzeug `supabase`, das im Projekt schon steckt.
12. **Befunde der unabhängigen Prüfung,** alle behoben: Befund 1 (mittel): Riss beim Zurückspielen die Verbindung ab, stürzte das Programm ohne Auskunft ab; jetzt sagt es, ob nichts geändert ist oder ob es unklar ist. Befund 2 (mittel): Die Anleitung sagte nicht, dass seit der Sicherung Entfernte und Ausgetretene wieder dabei sind. Befund 3 (gering): Falsches Passwort und unlesbare Adresse nennt es jetzt beim Namen. Befund 4 (gering): Ohne `--ersetzen` zeigt es, was in der Datenbank und was in der Sicherung steht, und die Anleitung sieht erst damit nach. Befund 5 (gering): Der Probelauf legt jetzt für jede gesicherte Tabelle selbst etwas an. Befunde 6 bis 8 (gering): `npm install`, Time Machine und doppelte Erinnerungsmails in der Anleitung.

## 2026-12-31 Sicherung läuft jede Nacht (#116)

Teil 2 der Sicherung für NFA-03, nach „Sicherung der Spielstände (#23)“; dort steht, warum sie bei Supabase entsteht und was darin steht. Ersetzt dort KI Nr. 5 (Ablage nur auf dem eigenen Rechner). Szenarien im Issue #116. Einrichten und Betrieb: `docs/betrieb.md`, Schritt F und „Nächtliche Sicherung“.

### Von Sebastian noch zu entscheiden

Vor der ersten echten Sicherung; Fragen und Empfehlungen stehen in den Kommentaren von #116: ein Halbsatz in der Datenschutzerklärung, die Sperre für `lokal/sicherungen` und ein eigenes Cloudflare-Konto für die Sicherungen. Cloudflare verlangt für den Speicher außerdem eine Zahlungsart.

### Von der KI entschieden

1. **Die Datenbank startet das Programm jede Nacht um 1:47 Uhr Weltzeit** (`start_backup`), genau wie bei den Erinnerungsmails (#115, KI Nr. 3): mit eigenem Geheimnis aus dem Vault und fest in Frankfurt. Fehlen die Angaben, passiert nichts; so sichert die Testdatenbank nie. Meldet Supabase, dass das Programm woanders läuft, sichert es nichts.
2. **Das Programm kennt nur die Adresse für Speicher in der EU.** Einen Speicher ohne Festlegung auf die EU findet Cloudflare dort nicht. Ein Fehler beim Anlegen fällt so sofort auf, statt dass Daten außerhalb der EU landen.
3. **Die Unterschrift für Cloudflare rechnet das Programm selbst aus,** ohne Paket: Es muss eine einzelne Datei bleiben, die Sebastian im Dashboard einsetzt. Das Verfahren ist genormt; geprüft ist es mit einer zweiten, unabhängigen Rechnung im Test und einmalig von Hand gegen den Speicher der lokalen Supabase, der dasselbe Verfahren verlangt. Gegen Cloudflare selbst zeigt es erst Schritt F11.
4. **GitHub sieht jeden Morgen um 5:23 Uhr Weltzeit nach,** gut drei Stunden nach dem Start der Sicherung, und verlangt eine Sicherung seit dem letzten geplanten Start. Das ist strenger als die 26 Stunden aus dem Issue: Eine Sicherung, die Sebastian am Vortag von Hand angelegt hat, verdeckte sonst eine ausgefallene Nacht. Startet GitHub den Ablauf verspätet, stört das nicht. Scheitert die Prüfung, kommt ein Issue wie bei #43, Nr. 7.
5. **Das Programm löscht selbst nichts.** Das Löschen nach 29 Tagen macht die Regel bei Cloudflare; ob sie greift, steht als Punkt in der Generalprobe. Nachteil: Eine vergessene Regel fiele sonst nicht auf.
6. **Auf dem Mac legt `npm run db:backup` weiter in einen Ordner ab;** dafür stellt es Cloudflare nach, statt dass das Programm selbst einen zweiten Weg kennt.
7. **Befunde der unabhängigen Prüfung,** alle behoben: M1 (mittel): Das Nachsehen blieb nach einer ausgefallenen Nacht grün, wenn am Vortag von Hand gesichert wurde (Nr. 4). M2 und M3 (mittel): Die Anleitung für den Ernstfall sagte nicht, was bei einer gescheiterten Sicherung des jetzigen Stands gilt, und ließ den Wechsel in den Ordner des Projekts aus. G1 (gering): Ein mitkopierter Zeilenumbruch in den Angaben sah aus wie eine Störung bei Cloudflare. G2 bis G4 (gering): Fehlermeldungen, Reihenfolge und eine zu feste Zusage zum Löschen in der Anleitung.

## 2026-12-31 Brett als Vorlage kopieren (#13)

BRT-07 bekommt in `docs/anforderungen.md` den Satz „Kopieren darf der Ersteller und jeder Mitspieler, der die Aufgaben sehen darf; wer kopiert, wird Ersteller des neuen Spiels. Übernommen werden Aufgaben und Einstellungen, nicht Mitspieler, Haken, Beweise und Enddatum.“ (von Sebastian am 04.12.2026 freigegeben, Frage 4 im Protokoll von #13). Klärung und Szenarien im Issue #13. Glossar um „Als Vorlage kopieren“ ergänzt.

### Von der KI entschieden

1. **„Nicht mehr auf dem Brett“ bekommt nur der Ersteller mit.** Andere Mitspieler sehen diese Aufgaben nie (2026-12-06, „Aufgaben unter ‚Nicht mehr auf dem Brett‘ beim Start“), also auch nicht über den Umweg einer Kopie. Der Ersteller bekommt sie in jedem Zustand des Spiels, wie es das Issue verlangt; im laufenden Spiel bleiben sie weiter unsichtbar. Sebastian prüft das beim Ansehen des Pull Requests (Protokoll vom 31.12.2026 in #13).
2. **Kopiert wird in der Datenbank** (`copy_game`), in einem Schritt: So entsteht nie eine halbe Kopie, und die Datenbank prüft selbst, wer kopieren darf. Ändert der Ersteller gerade die Größe oder entfernt er jemanden, wartet das Kopieren kurz und richtet sich nach dem neuen Stand.
3. **Eine Kopie je geöffnetem Spiel, bis sie gelungen ist.** Die App denkt sich die Kennung der Kopie vorher aus, wie beim Anlegen (#32), und behält sie auch nach „Abbrechen“. Ging nur die Antwort verloren, kommt gleich „Keine Verbindung …“, und der nächste Versuch öffnet die schon angelegte Kopie. Selbst nachzusehen dauerte im Funkloch rund 7 Sekunden ohne Meldung. Nachteil: Ändert man in diesem seltenen Fall vor dem nächsten Versuch noch Aufgaben im Original, fehlen diese Änderungen in der Kopie.
4. **Den Titel kürzt die App,** weil nur sie sichtbare Zeichen zählt (ein Emoji zählt als eines); die Datenbank hält wie bei jedem Titel nur grob dagegen.
5. **Ein gerade getippter Titel oder ein Enddatum wird vor der Rückfrage gespeichert,** sonst ginge es beim Wechsel ins neue Spiel verloren und die Kopie hieße noch wie vorher.
6. **Der Hinweis „Kopie angelegt. …“ bleibt stehen, bis man die Kopie verlässt oder startet,** statt nach ein paar Sekunden zu verschwinden: Titel und Enddatum stehen weiter unten auf der Seite.
7. **Datenschutzerklärung der Vereinsseite:** Aufgaben können jetzt Personen sehen, die im ersten Spiel nicht dabei waren, und die Kopie bleibt, auch wenn das erste Spiel gelöscht wird. Dafür gibt es ein Issue in `sebivtt/scpp-homepage` (Link im Issue #13).
8. **Befunde der unabhängigen Prüfung,** alle behoben: M1 (mittel): Ließ sich ein getippter Titel vor dem Kopieren nicht speichern, stand die Meldung oben außerhalb des Bilds, und der Tipp schien nichts zu bewirken; jetzt holt die App sie ins Bild. G1 (gering): Ein Titel aus sehr vielen zusammengesetzten Emojis ließ sich nicht kopieren, weil er mit „(Kopie)“ zu lang für die Datenbank war; jetzt kürzt die App ihn weiter. G2 (gering): Tests ergänzt (Fotos im Original, gelöschte Fotos, Hinweis verschwindet nach dem Start).

## 2026-12-31 Mitteilungen aufs Handy (#117)

Teil 1 von OFF-03: einschalten und Spielstart; Bestätigungsanfragen und Bingos folgen mit #118, dann auch der neue Text von OFF-03. Klärung in #14, Szenarien im Issue #117. Glossar um „Mitteilung“, „Meine Mitteilungen“ und „Zustelladresse“ ergänzt. Einrichten und Betrieb: `docs/betrieb.md`, Schritt G und „Mitteilungen aufs Handy“.

### Von Sebastian noch zu entscheiden

Ob es Mitteilungen auch auf Android geben soll (Kommentar vom 31.12.2026 in #117). Dann käme Google als Empfänger dazu. Empfehlung und jetziger Stand: nur iPhone und iPad.

### Von der KI entschieden

1. **Der Versand läuft bei Supabase in Frankfurt** (`supabase/functions/send-notifications`), aus demselben Grund wie bei den Erinnerungsmails (#115, KI Nr. 1): Namen, Titel und Zustelladressen kommen nicht zu GitHub. Die Datenbank startet das Programm beim Spielstart sofort, mit eigenem Geheimnis und ohne Personendaten in der Anfrage.
2. **Direkt zu Apple, ohne Dienst dazwischen.** Anbieter wie OneSignal oder Firebase wären ein weiterer Empfänger. Der Weg ist genormt („Web Push“), kostenlos und braucht kein Konto bei Apple.
3. **Die Verschlüsselung rechnet das Programm selbst aus,** mit den eingebauten Funktionen der Umgebung statt eines Pakets: Es muss eine einzelne Datei bleiben, die Sebastian im Dashboard einsetzt. Ein Test entschlüsselt jede Mitteilung mit einer zweiten, unabhängigen Rechnung, die wiederum am Beispiel der Norm (RFC 8291) geprüft ist. Gegen Apple selbst zeigt es erst Schritt G7.
4. **Nur Zustelladressen von Apple** (`*.push.apple.com`) nimmt die Datenbank an. Zwei Gründe: Jeder kann eine Adresse an der App vorbei eintragen, und unser Server schickt dorthin Anfragen; so lässt er sich nicht auf fremde Ziele lenken, auch nicht über eine Weiterleitung. Und vereinbart ist nur Apple als Empfänger.
5. **Die Zustelladresse hängt an der Anmeldung,** höchstens eine je Anmeldung. Mit dem Abmelden löscht die Datenbank sie selbst. Ohne Netz löst das iPhone sie auf, und Bingo löscht sie, wenn Apple das beim nächsten Versuch meldet. Wer sich danach auf demselben Handy anmeldet, schaltet selbst neu ein.
6. **Der öffentliche Schlüssel kommt aus der Datenbank,** nicht aus dem Bau der App. So braucht es keine Angabe bei GitHub, und solange Sebastian ihn nicht einträgt, fehlt der Abschnitt in der App ganz: In der echten App lässt sich nichts einschalten, bevor die Datenschutzerklärung nachgezogen ist.
7. **Anders als bei den Erinnerungsmails wird auch `bingo-test` eingerichtet,** mit eigenen Schlüsseln: Nur so lässt sich eine Mitteilung vor dem Übernehmen auf einem echten iPhone ausprobieren.
8. **Eine Störung beim Versand verhindert nie den Spielstart.** Bei Apple versucht es das Programm zweimal; was eine Stunde liegen blieb, fällt weg. Apple versucht die Zustellung einen Tag lang, etwa wenn das Handy aus ist.
9. **Ein Tipp öffnet das Spiel** über denselben Link wie in den Erinnerungsmails (`/spiel/<Kennung>`), in der App auf dem Home-Bildschirm. Ist sie schon offen, wechselt sie dorthin.
10. **„Pisten-Bingo“ statt „Bingo“** im Hinweis auf die iPhone-Einstellungen, weil die App dort so heißt. Dazugekommen sind „Auf diesem Gerät eingeschaltet.“, der Satz für Android und Computer und einer für ein iPhone mit zu altem iOS.
11. **Der Abschnitt fehlt in beendeten Spielen,** weil von dort nichts mehr kommt.
12. **Die Schalter sind in der nächtlichen Sicherung, Zustelladressen nicht:** Sie gehören zu Anmeldungen, die eine Sicherung nicht enthält.
13. **Datenschutzerklärung der Vereinsseite:** Apple ist ein neuer Empfänger, Zustelladresse und Schalter sind neue Daten; Issue: https://github.com/sebivtt/scpp-homepage/issues/137.
14. **Befunde der unabhängigen Prüfung,** alle behoben: M1 (mittel): Ging beim Einschalten nur die Antwort verloren und meldete man sich dann ohne Netz ab, kamen dort weiter Mitteilungen an; jetzt löst die App jeden Rest auf. M2 (mittel): Nach einem neuen Schlüssel stand weiter „eingeschaltet“ da, und der Knopf fehlte. M3 (mittel): Scheiterte nur die Abfrage zu den Mitteilungen, öffnete sich das ganze Spiel nicht. M4 (mittel): In der Anleitung fehlte, wie der Ordner auf dem Mac auf den richtigen Stand kommt. G1 (gering): Wechselte das Konto ohne Abmelden, blieb die Zustelladresse der ersten Person gültig. G3 (gering): Lücken in der Doku zu Empfängern und Löschen. G4 (gering): die Tests dazu. G2 (gering): Den Schalter „Spielstart“ kann man auch ändern, ohne Mitteilungen einzuschalten, wie im Issue verlangt („für jeden Mitspieler“); angepasst wird der Vorschlag für die Datenschutzerklärung.
15. **Nach einer Zustelladresse sieht die App nur auf dem Home-Bildschirm nach.** Die Korrektur zu M1 fragte zuerst überall danach; auf GitHub blieb der Testbrowser mit Safaris Technik am Computer dabei stehen, und die Anmeldeseite erschien nicht. Außerhalb des Home-Bildschirms gibt es ohnehin nie eine.

## 2026-12-31 Mitteilungen bei Bestätigungsanfragen und Bingos (#118)

Teil 2 von OFF-03, auf „Mitteilungen aufs Handy (#117)“ aufgebaut. Klärung in #14, Szenarien im Issue #118. OFF-03 hat jetzt den Wortlaut, den Sebastian am 04.12.2026 freigegeben hat (#14). Glossar um „Gemeldetes Bingo“ ergänzt.

### Von der KI entschieden

1. **Die Datenbank merkt sich, was schon gemeldet ist** (`announced_bingos`), und vergleicht es nach jedem Haken mit der Rangliste. Nur so meldet sich ein erstes Bingo auch dann nur einmal, wenn es zwischendurch wegfällt, und ein neuer Gewinner auch, wenn er es durch einen zurückgenommenen Haken wird. Rangliste und Gewinner werden weiter bei jeder Abfrage aus den Haken gerechnet; diese Tabelle zeigt niemandem etwas an.
2. **Gleichzeitige Bingos kommen nacheinander an die Reihe,** je Spiel. Sonst hielte sich jeder der beiden für den Ersten, und zweimal ginge „hat gewonnen“ hinaus.
3. **Auch wer durch Austreten oder Entfernen eines anderen Gewinner wird, wird gemeldet.** Das Issue nennt „wenn sich der Gewinner ändert“, und die Rangliste zeigt es genauso.
4. **„Eigenes Tun“ heißt: die Person, um die es geht.** Bestätigt Tom ein Feld und Anna hat dadurch ein Bingo, bekommt auch Tom die Mitteilung, so wie Anna in S79 erfährt, dass Ben durch ihren zurückgenommenen Haken gewinnt.
5. **Ein Tipp auf eine Anfrage öffnet das Spiel mit „Bitte bestätigen“,** nicht die Startseite, weil dort Anfragen aus allen Spielen stehen. Wartet sie nicht mehr, sagt die App, was aus ihr wurde, mit denselben Sätzen wie nach „Bestätigen“ (#8).
6. **Die Schalter bleiben bis zum Ende der Nachfrist sichtbar** statt wie in #117 (KI Nr. 11) nur bis zum Spielende: Bis dahin kommen noch Bestätigungen und Bingos an, und abschalten muss man sie können. Danach geht aus dem Spiel nichts mehr hinaus.
7. **Die Frage auf der Startseite** kommt nur, wo der Knopf „Mitteilungen einschalten“ auch ginge, und nur mit einem Spiel, das nicht beendet ist. Beantwortet ist sie je Person und Gerät, auch mit „Nein“ im Fenster des iPhones.
8. **Das Programm nennt der Datenbank, wofür es Sätze hat.** Sebastian setzt es von Hand bei Supabase ein, die Datenbank ändert sich beim Übernehmen von selbst. Bis das neue Programm dort ist, verschickt das alte nur den Spielstart und nie einen falschen Satz.
9. **Eine Störung hält nie einen Haken, eine Anfrage, eine Bestätigung oder einen Austritt auf,** auch nicht langes Warten (höchstens 3 Sekunden). Ein dabei verpasstes Bingo meldet der nächste Haken im Spiel nach.
10. **Keine Grenze für die Zahl der Mitteilungen.** Wer immer wieder einen Haken setzt und zurücknimmt oder fragt und zurückzieht, löst jedes Mal eine aus. Unter Freunden reicht, dass jeder sie je Spiel abschalten kann.
11. **Was gemeldet ist, steht in der nächtlichen Sicherung,** sonst käme nach dem Zurückspielen alles noch einmal. Neue Empfänger gibt es nicht; dass Apple jetzt häufiger angesprochen wird und was Bingo zusätzlich speichert, steht im Issue zur Datenschutzerklärung: https://github.com/sebivtt/scpp-homepage/issues/137.
12. **Befunde der unabhängigen Prüfung,** keiner „hoch“, alle behoben: M1 (mittel): Ohne Netz getippt, erfuhr man nie, was aus der Anfrage wurde; jetzt fragt die App nach, sobald das Netz zurück ist. M2 (mittel): Hing nur die Abfrage zur Frage nach Mitteilungen, wartete die ganze Startseite; jetzt höchstens eine Sekunde. M3 (mittel): Nach dem Zurückspielen einer Sicherung von vor #118 hätten sich alte Bingos noch einmal gemeldet. M4 (mittel): In der Anleitung fehlte, dass das neue Programm in `bingo` erst nach dem Übernehmen eingesetzt wird. G1 (gering): Eine Anfrage konnte scheitern, während jemand ein Konto löscht. G2 (gering): Nach zwei Kontowechseln kam die Frage wieder. G3 und G4 (gering): Lücken in der Doku zu Cloudflare und zum Abschalten. G5 (gering): Die Beschreibung des Pull Requests war noch ein Entwurf.

## 2026-12-31 Claude Code liest keine Sicherungen (#129)

Für NFA-03, vor der ersten echten Sicherung. Führt den Punkt „Sperre für `lokal/sicherungen`“ aus „Sicherung läuft jede Nacht (#116)“, „Von Sebastian noch zu entscheiden“, aus. Anleitung: `docs/betrieb.md`, „Sicherung zurückspielen“.

### Von Sebastian entschieden

1. **Der Ordner `lokal/sicherungen` ist für Claude Code gesperrt** (31.12.2026, https://github.com/sebivtt/bingo/issues/116#issuecomment-8247402480).

### Von der KI entschieden

1. **Wie bei `.env`, an zwei Stellen:** `.claude/settings.json` sperrt das Lesewerkzeug, `.claude/hooks/sperren.py` die Befehle im Terminal.
2. **Erlaubt ist nur, was auf einer Liste steht:** Sichern, Zurückspielen, Einpacken, Verschieben in den Ordner, Löschen und Nachsehen, ob eine bestimmte Datei da ist. Welche Dateien da sind (`ls`), sieht die KI nicht: Das sperrt Claude Code wegen der Einstellung von sich aus, und nötig ist es nicht. Alles andere, was den Ordner nennt, wird abgewiesen; ein vergessener Befehl ist so gesperrt statt offen. Ein Test nimmt die Befehle direkt aus der Anleitung.
3. **Eine Suche mit `grep`, `rg` oder `git grep`, die auch den Ordner der Sicherungen erfasst, ist gesperrt, solange dort eine liegt,** weil sie den Inhalt nebenbei ausgeben würde. Ohne Sicherung geht sie wie immer.
4. **Es ist ein Schutz vor Versehen, nicht vor jedem Weg.** Nicht erkannt werden eine Kopie außerhalb des Ordners, ein eigenes Programm, das die Datei öffnet, und Befehle, die das ganze Projekt durchgehen, ohne den Ordner zu nennen: mit `find` jede Datei ausgeben, alles kopieren, packen oder vergleichen. Nicht gewählt: Sperren im Betriebssystem oder Verschlüsselung (im Issue ausgeschlossen).
5. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): Viele übliche Schreibweisen einer Suche durch das ganze Projekt gingen durch. M2 bis M4 (mittel): ebenso einige Schreibweisen des Pfads, etwa mit Leerzeichen oder geschweiften Klammern, und Programmtext, der die Datei öffnet, wenn Optionen oder `timeout` davorstanden. Alle vier behoben. G1 (gering): Harmlose Befehle wurden abgewiesen; die häufigsten gehen jetzt, die übrigen bleiben gesperrt, weil die Liste lieber zu eng ist. G2 (gering): Die Liste der Lücken (Nr. 4) war unvollständig; ergänzt. G3 (gering): Zwei kaum vorkommende Sonderzeichen lassen den Prüfschritt scheitern; er weist den Befehl dann ab, deshalb bleibt es so.

## 2026-12-31 Drei Reiter im Spiel: Brett, Rangliste, Verlauf (#132)

Für SPL-02, SPL-04 und NAW-05. Klärung und Szenarien im Issue #132. Ersetzt aus „Spiel starten und Felder ohne Nachweis abhaken (#6)“, dass man die Bretter der anderen über die Mitspielerliste öffnet: Nach dem Start geht das über die Rangliste.

### Von Sebastian entschieden

1. **Drei Reiter, und nach dem Start kein eigener Abschnitt „Mitspieler“ mehr** (31.12.2026, im Text des Issues zitiert).

### Von der KI entschieden

1. **Die nicht gewählten Reiter sind nur ausgeblendet,** nicht abgebaut. So läuft Hochladen weiter, und Eingetipptes und Meldungen bleiben.
2. **„Bingo!“ erscheint in jedem Reiter,** weil ein Foto fertig hochladen kann, während man den Verlauf ansieht.
3. **Lässt sich der Stand nicht neu laden, steht die Meldung in jedem Reiter,** mit „Nochmal versuchen“. Sonst sähe jemand im Verlauf nicht, dass er veraltet ist.
4. **Lässt sich beim Tippen auf „Zurück“ der Titel oder das Enddatum nicht speichern, wechselt die App zu „Brett“,** weil dort Eingabe und Meldung stehen.
5. **Auch wenn nur das Enddatum verstreicht, beginnt die Seite wieder bei „Brett“,** wie nach „Spiel beenden“.
6. **„Mitspieler verwalten“ zeigt nur Personen, bei denen der Ersteller etwas tun kann,** also nicht ihn selbst. Nach dem Spielende fehlt der Abschnitt; wer entfernt wurde, steht dann nirgends mehr.
7. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): Verstrich das Enddatum, während im Verlauf ein Foto groß offen war, sperrte das unsichtbar gewordene Fenster die ganze App. M2 (mittel): „Nochmal versuchen“ in Rangliste und Verlauf lud das Brett nicht mit. M3 (mittel): Bei der größten Schrift ließ sich „Brett“ auf dem iPhone SE zur Seite schieben, weil eine Überschrift der Einstellungen nicht umbrach; das war schon vorher so. Alle drei behoben. G1 (gering): Beim Ersteller ragen bei der größten Schrift weiter die Knöpfe „Entfernen“ über; das ist #85. G2 (gering): Die Beschreibung des Pull Requests war noch ein Entwurf. G3 (gering): Test ergänzt.

## 2026-12-31 Eigener Einstellungsbereich im Spiel hinter einem Zahnrad (#133)

Für BRT-05, BRT-07, EIN-01, EIN-02, SPL-05 und OFF-03; die Anforderungen selbst ändern sich nicht. Klärung und Szenarien im Issue #133. **Mitspieler sehen die Einstellungen nur noch als kurze Zeile,** z. B. „5×5 · läuft bis 12.03.“. Das ersetzt aus „Meine Spiele und Spiel anlegen (#32)“, dass sie alle Einstellungen gesperrt sehen, und aus „Drei Reiter im Spiel (#132)“, KI Nr. 6, dass unter dem Brett verwaltet wird; wen die Liste zeigt, bleibt wie dort.

### Von Sebastian entschieden

1. **Ein eigener Einstellungsbereich statt einer langen Seite** (31.12.2026, im Text des Issues zitiert).

### Von der KI entschieden

1. **Eine Seite ohne Untermenüs,** höchstens fünf kurze Abschnitte. Endgültiges steht ganz unten.
2. **Spiel und Einstellungen bleiben beide aufgebaut,** nur eins ist zu sehen. So läuft Hochladen weiter, und „Zurück“ führt an dieselbe Stelle.
3. **Nur was gespeichert ist, lässt sich verlassen.** Scheitert das Speichern bei „Zurück“, bleiben die Einstellungen mit der Meldung am Feld offen. Neu gilt das auch für einen Schalter, dessen Speichern erst nach dem Tipp auf „Zurück“ scheitert; sonst spränge er unbemerkt zurück.
4. **Tippt man auf eine Mitteilung, während ein Titel halb getippt ist,** speichert die App ihn erst und wechselt dann. Geht das nicht, bleiben die Einstellungen offen; zur Mitteilung geht es mit dem nächsten gelungenen „Zurück“.
5. **Zwei Meldungen nennen jetzt den Ort,** weil das Feld nicht mehr auf derselben Seite steht: „Das Enddatum ist schon vorbei. Wähle in den Einstellungen ein neues.“ und „Kopie angelegt. Pass Titel und Enddatum in den Einstellungen an.“
6. **In „Mitspieler“ rutscht der Knopf bei großer Schrift unter den Namen.** Sonst ragte er über den Rand (G98). Alles Weitere dazu bleibt bei #85.
7. **Die Spielseite beginnt beim Öffnen immer oben,** auch nach Start und Ende. Sonst stünde nach „Spiel beenden“ das Ergebnis außerhalb des Bilds.
8. **Solange die App vor „Zurück“ oder vor dem Kopieren speichert, nimmt die Einstellungsseite keinen Tipp an.** Sonst öffnete sich bei langsamem Netz eine Rückfrage auf der schon verlassenen Seite und sperrte unsichtbar die ganze App.
9. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): der Fall aus Nr. 8. M2 (mittel): Ein Leerzeichen am Ende des Titels hielt einen später ohne Netz in den Einstellungen fest, obwohl alles gespeichert war. G1 (gering): Dazu fehlten Tests. G2 (gering): Die Beschreibung des Pull Requests war noch ein Entwurf. Alle behoben.

## 2026-12-31 Startseite: Spiele zuerst, Name und Abmelden in ein Profil (#134)

Für ANM-02 und OFF-02; die Anforderungen selbst ändern sich nicht. Klärung und Szenarien im Issue #134.

### Von Sebastian entschieden

1. **Die Spiele stehen zuerst, was man selten braucht, steht in einem Profil** (31.12.2026, im Text des Issues zitiert).

### Von der KI entschieden

1. **Das Profil ist eine eigene Seite, kein kleines Menü.** Dort ist Platz für das, was später dazukommt (#135, vielleicht #27 und #28).
2. **Der Profilknopf steht nur auf der Startseite.** Im Spiel steht an der Stelle das Zahnrad (#133); zwei ähnliche Zeichen nebeneinander verwirren.
3. **Das Profil zeigt keine Mail-Adresse,** weil das Issue sie nicht verlangt.
4. **„Name ändern“ und „Abmelden“ sind umrandete Knöpfe** statt bloßer Schrift, damit man sie als Knöpfe erkennt. „Abmelden“ ist nicht rot: Man kann sich jederzeit wieder anmelden, und geht dabei etwas verloren, fragt die App nach (#41).
5. **„Neues Spiel“ und „Spiel beitreten“ beginnen immer oben,** auch wenn man auf der Startseite weit nach unten gerollt ist.
6. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): „Neues Spiel“ öffnete mitten im Formular, wenn man auf der Startseite erst zum Knopf rollen musste; bei großer Schrift galt das auch für „Spiel beitreten“. Behoben.

## 2026-12-31 Anfragen und Home-Bildschirm-Hinweis als Zeilen (#135)

Für OFF-02, NAW-04 und NFA-01; die Anforderungen selbst ändern sich nicht. Klärung und Szenarien im Issue #135. **Ersetzt aus „Bestätigung durch einen Mitspieler (#8)“,** dass Anfragen im Spiel offen dastehen, **und aus „Hinweis zum Home-Bildschirm (#73)“,** dass der Hinweis eine große Karte ist und nach „Verstanden“ nirgends mehr steht. Wer welchen Hinweis bekommt, bleibt wie dort.

### Von Sebastian entschieden

1. **Beides steht im Spiel nur noch als Zeile da, und die Schritte bleiben im Profil auffindbar** (31.12.2026, im Text des Issues zitiert).

### Von der KI entschieden

1. **Auf der Startseite bleiben Anfragen offen stehen,** damit man sie nicht übersieht.
2. **Nach einer Antwort bleiben die übrigen aufgeklappt.** War keine mehr offen, kommt die nächste wieder zugeklappt.
3. **Zugeklappt ist nur ausgeblendet:** Ein halb getippter Ablehnungsgrund bleibt.
4. **Nach dem Tipp auf eine Mitteilung holt die App genau diese Anfrage ins Bild,** auch wenn mehrere offen sind. Vorher galt das nur für den ganzen Abschnitt.
5. **Der Hinweis ist kleiner geschrieben als die Anfragen und hat keine Karte.** So passt er in eine Zeile, und die Anfragen fallen mehr auf.
6. **Karte des Gewinners und Abstände im Spiel sind etwas flacher,** sonst passte das Brett nicht ganz ins Bild.
7. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): Wer über eine Mitteilung kam und bei einer anderen Anfrage zu spät war, sah die Meldung nicht, weil die Seite zur angetippten zurücksprang. Behoben; die Meldung kommt jetzt immer ins Bild. G1 (gering): In `docs/gestaltung.md` fehlte, dass das Brett nur mit einzeiligem Titel und Gewinner ganz zu sehen ist; ergänzt. G2 (gering): Zwei Kommentarzeilen im Code waren zu lang; umbrochen.

## 2026-12-31 Feldkarte, Anfragen und Gewinner in klaren Sätzen (#136)

Für SPL-02, SPL-03 und NAW-04; die Anforderungen selbst ändern sich nicht, nur das Glossar nennt den neuen Wortlaut. Klärung und Szenarien im Issue #136. **Ersetzt den Wortlaut aus „Bingo, Gewinner, Rangliste und Spielende (#7)“,** dass schon im laufenden Spiel „Anna hat gewonnen!“ steht, **und aus „Bestätigung durch einen Mitspieler (#8)“,** dass eine Anfrage „Anna: Als Erster am Lift · Skiurlaub 2027 · Du warst dabei“ lautet. Wer gewinnt und wer was sieht, bleibt wie dort.

### Von Sebastian entschieden

1. **Auf der Karte eines Felds ist die Aufgabe die Überschrift, Anfragen sind ganze Sätze mit Frage, und im laufenden Spiel heißt es „Tom hat das erste Bingo! Das Spiel läuft weiter.“** (31.12.2026, im Text des Issues zitiert).

### Von der KI entschieden

1. **Fällt das früheste Bingo weg, steht derselbe Satz mit dem nächsten Namen da.** Gemeint ist das erste, das noch besteht (SPL-03).
2. **Mitteilungen aufs Handy bleiben, wie sie sind,** auch „Anna hat gewonnen!“ (#118).
3. **Beim Freifeld ist „Freifeld“ die Überschrift,** weil es dort keine Aufgabe gibt.
4. **Die neue Karte gilt auch für Mitspieler, die vor dem Start ein Feld ansehen,** sonst sähe dasselbe Feld vor und nach dem Start verschieden aus. Das Fenster zum Füllen und Korrigieren bleibt, wie es ist.
5. **„Das Spiel läuft weiter.“ steht klein in einer eigenen Zeile,** und der Satz darüber ist etwas kleiner als „Tom hat gewonnen!“. So passt das Brett darunter weiter ganz ins Bild (#135), außer bei sehr langen Namen.
6. **Die Karte beginnt beim Öffnen immer oben,** auch bei langer Aufgabe und großer Schrift. Dafür bekommt die Karte selbst den Fokus und nicht der erste Knopf; sonst rollte der Browser dorthin, und der Anfang der Aufgabe wäre nicht zu sehen.
7. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): Schon mit einem Namen wie „Johannes“ brach der neue Satz um, und das Brett passte nicht mehr ganz ins Bild; der Satz ist jetzt kleiner. G1 (gering): In `docs/gestaltung.md` fehlte, dass fremde Bretter den verlangten Nachweis nicht nennen; ergänzt. G2 (gering): Die Beschreibung des Pull Requests war noch nicht vollständig; ergänzt.

## 2026-12-31 Knöpfe immer als Knöpfe erkennbar (#112)

Für NFA-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #112, die Arten von Knöpfen in `docs/gestaltung.md`, „Knöpfe“. **Ersetzt aus „Anfragen und Home-Bildschirm-Hinweis als Zeilen (#135)“, KI Nr. 5,** dass der Hinweis zum Home-Bildschirm ohne Fläche dasteht; kleiner geschrieben bleibt er.

### Von Sebastian entschieden

1. **Übernehmen ist grün, „Abbrechen“ rot umrandet, Endgültiges rot gefüllt, die Hauptknöpfe bleiben blauviolett, alles Übrige ist eine graue Fläche mit Rahmen** (31.12.2026, Protokoll im Issue).
2. **„Schließen“ ist neutral,** weil dabei nichts verloren geht (31.12.2026, Nachtrag zum Protokoll).

### Von der KI entschieden

1. **Zahnrad, Profil und die Zeilen zum Aufklappen sind neutrale Knöpfe,** denn auch sie bestanden nur aus Schrift oder Zeichen (G84). Nur die Reiter sind ausgenommen.
2. **„Abmelden“ ist in der Rückfrage rot gefüllt,** weil sie nur kommt, wenn dabei etwas verloren geht (#41); der Knopf im Profil bleibt neutral (#134).
3. **„Zurücknehmen“ bleibt blauviolett:** Der Haken lässt sich gleich wieder setzen. Hängt ein Foto oder Video daran, heißt der Knopf „Löschen“ und ist rot.
4. **„Name ändern“ ist bei einem doppelten Namen in der Einladung ein Hauptknopf, im Profil neutral,** wie es die Tabelle über das bisherige Aussehen festlegt.
5. **Ein kurzer Tipp klingt eine Viertelsekunde nach,** sonst sähe man ihn kaum.
6. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): Ein Tipp ganz am Rand konnte ins Leere gehen, weil der Knopf beim Antippen etwas schrumpft; seine Fläche zum Antippen bleibt jetzt gleich groß. G1 (gering): Der Test besuchte die Ansicht nach einer Videoaufnahme nicht; ergänzt. G2 (gering): Mit „Bewegung reduzieren“ klang die Hervorhebung nicht aus; jetzt schon, nur ohne Bewegung.

## 2026-12-31 Mitteilung zum ersten Bingo (#139)

Für OFF-03; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #139. **Ersetzt den Wortlaut „Anna hat gewonnen!“,** den Sebastian am 04.12.2026 für die Mitteilung bestätigt hatte (#14), **und aus „Feldkarte, Anfragen und Gewinner in klaren Sätzen (#136)“ KI Nr. 2,** dass die Mitteilungen bleiben, wie sie sind.

### Von Sebastian entschieden

1. **Die Mitteilung lautet „Anna hat das erste Bingo!“,** und das Programm bei Supabase wird dafür noch einmal eingesetzt (31.12.2026, Protokoll im Issue).

### Von der KI entschieden

1. **Derselbe Satz gilt, wenn der Gewinner wechselt, und auch in der Nachfrist.** Gemeint ist das erste noch bestehende Bingo (SPL-03); wer gewonnen hat, steht erst nach der Nachfrist fest.
2. **Die Erinnerungsmail sagt weiter „hat gewonnen!“,** weil sie erst nach dem Ende kommt.
3. **Nur das Programm ändert sich, nicht die Datenbank.** So ist egal, ob Sebastian es vor oder nach dem Übernehmen einsetzt: Bis dahin kommt der alte Satz, und nichts geht verloren.
4. **Befunde der unabhängigen Prüfung,** nur drei „gering“, alle behoben: G1: Die Fehlerhilfe schickte beim Einsetzen eines neuen Programms noch zur Anleitung fürs Neuanlegen. G2: Der Kommentar im Programm ebenso. G3: „Zuletzt geändert mit #139“ stand doppelt.

## 2026-12-31 „Schon erledigt“ und „schon vorbei“ statt „Das hat nicht geklappt“ (#60)

Für BRT-05 und EIN-02; die Anforderungen selbst ändern sich nicht. Klärung und Szenarien im Issue #60. Führt fort, was seit „Mitspieler verwalten (#37)“ Nr. 11, B2, beim Entfernen gilt.

### Von der KI entschieden

1. **Vor „schon erledigt“ sieht die App nach,** ob das Spiel oder die Aufgabe wirklich weg ist bzw. ob man nicht mehr dabei ist. Die Datenbank antwortet auf „schon weg“ und „nicht erlaubt“ gleich; ohne Nachsehen verschwände ein echter Fehler still. Lässt sich ohne Netz nicht nachsehen, steht „Keine Verbindung …“ da.
2. **„Dieses Spiel ist schon vorbei.“ gilt für alles, was die Datenbank deshalb ablehnt,** außer wo schon „Das Spiel ist vorbei.“ steht (Abhaken, Fotos und Videos, Bestätigen).
3. **War ein Feld schon leer, lädt das Brett neu,** denn auf dem anderen Gerät kann dort inzwischen eine neue Aufgabe stehen.
4. **Befund der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): Kam eine Aufgabe auf dem anderen Gerät unter „Nicht mehr auf dem Brett“ und startete dort das Spiel, galt sie beim Leeren als schon weg, obwohl es sie noch gibt. Behoben: Nach dem Start gilt nichts mehr als „schon geleert“.

## 2026-12-31 Nach dem Spielende hält ungespeicherter Text nicht mehr in den Einstellungen fest (#79)

Für BRT-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #79. Ergänzt „Eigener Einstellungsbereich im Spiel hinter einem Zahnrad (#133)“, Nr. 3 und 4: „Nur was gespeichert ist, lässt sich verlassen“ gilt nur, solange sich noch speichern lässt.

### Von der KI entschieden

1. **Scheitert das Speichern bei „Zurück“, fragt die App die Datenbank, ob das Spiel vorbei ist.** Nur dann verwirft sie Titel und Enddatum und geht ins Spiel; dort steht oben „Dieses Spiel ist schon vorbei.“. Die Uhr des Handys zählt dabei nicht. Ohne Netz bleibt die Seite stehen wie bisher.
2. **Das gilt auch für einen leeren oder zu langen Titel,** den die App sonst gar nicht erst abschickt; sonst säße man damit weiter fest.
3. **Tipp auf eine Mitteilung:** Führt sie zu demselben Spiel, steht der Satz dort. Führt sie zu einem anderen, steht er nicht da, denn dort wäre er falsch.
4. **„Als Vorlage kopieren“ hing genauso fest.** Jetzt erscheint beim ersten Tippen der Satz am Titel, und der gespeicherte Titel gilt wieder; beim nächsten Tippen kommt die Rückfrage. Die App kopiert nicht sofort, damit niemand den neuen Titel in der Kopie erwartet.
5. **Kommt binnen 5 Sekunden keine Antwort, ob das Spiel vorbei ist,** gilt es als nicht vorbei, und die Seite bleibt mit der Meldung offen.
6. **Befunde der unabhängigen Prüfung,** keiner „hoch“, alle behoben: M1 (mittel): Blieb bei schlechtem Netz diese Antwort aus, ließ sich ein leerer Titel nicht mehr ausfüllen; daher Nr. 5. G1 (gering): Nach „Als Vorlage kopieren“ und „Zurück“ sah das beendete Spiel weiter laufend aus. G2 (gering): Ein Test für die Uhr nach Mitternacht fehlte.

## 2026-12-31 Nach einem Verbindungsfehler zählt bei den Einstellungen, was wirklich gespeichert ist (#82)

Für BRT-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #82. Ergänzt „Meine Spiele und Spiel anlegen (#32)“, Nr. 5: Schalter und Auswahl springen erst zurück, wenn die App nachgesehen hat.

### Von der KI entschieden

1. **Reißt beim Speichern die Verbindung ab, holt die App das Spiel sofort einmal neu.** Steht die Änderung darin, gilt sie als gespeichert, ohne Meldung, auch bei „Zurück“. Sonst springt der Schalter zurück, und die Meldung bleibt; Titel und Enddatum bleiben stehen.
2. **Kommt binnen 5 Sekunden keine Antwort, gilt der zuletzt bekannte Stand mit der Meldung.** Ist das Netz zurück, lädt die Seite wie bisher neu; die Meldung verschwindet nur, wenn sich die Änderung als gespeichert herausstellt.
3. **Schalter und Auswahl richten sich nach dem gespeicherten Stand, sobald nichts mehr unterwegs ist,** nicht nach jeder einzelnen Antwort. Sonst spränge ein Schalter kurz zurück, den man gerade zum zweiten Mal angetippt hat.
4. **Ein Stand, der vor der eigenen Änderung gelesen wurde, aber erst danach ankommt, zählt nicht;** die App liest dann noch einmal. Sonst setzte er den Schalter auf den alten Stand zurück.
5. **Ein auf einem anderen Gerät geänderter Titel oder ein geändertes Enddatum gilt nicht als hier eingetippt.** Bisher überschrieb „Zurück“ nach dem Umschalten eines Schalters den neuen Titel mit dem alten.
6. **Befunde der unabhängigen Prüfung,** keiner „hoch“, alle behoben: M1 (mittel): Nr. 4 galt noch nicht, wenn die Antwort aufs eigene Speichern verloren ging. M2 (mittel): Nr. 5 galt noch nicht, wenn man auf „Zurück“ tippte, während der Schalter noch speicherte. G1 (gering, schon vorher vorhanden): Ein gerade entferntes Enddatum konnte durch ein Nachladen zurückkommen.

## 2026-12-31 Obergrenzen für Spiele und Aufgaben (#57)

Für BRT-01 und BRT-07; die Anforderungen selbst ändern sich nicht. Klärung und Szenarien im Issue #57. Schützt davor, dass ein einziges Konto die Datenbank füllt und dann niemand mehr etwas speichern kann.

### Von Sebastian entschieden

1. **Höchstens 50 selbst angelegte Spiele je Konto und 200 Aufgaben je Spiel** (31.12.2026, Protokoll im Issue).

### Von der KI entschieden

1. **Gezählt wird, was es noch gibt:** auch beendete und kopierte Spiele und Aufgaben unter „Nicht mehr auf dem Brett“. Gelöschtes zählt nicht, Spiele, in denen man nur mitspielt, auch nicht.
2. **Die Grenzen gelten nur beim Anlegen.** Was schon darüber liegt, bleibt und lässt sich ändern; eine Sicherung lässt sich weiter zurückspielen.
3. **Legen zwei Geräte gleichzeitig an, wartet das zweite kurz auf das erste.** Sonst zählten beide den alten Stand, und beide kämen durch.
4. **Ging beim 50. Spiel nur die Antwort verloren, öffnet der nächste Versuch dieses Spiel.** Reißt das Netz dabei wieder ab, steht „Keine Verbindung …“ da und nicht der Satz zur Grenze; der wäre dann falsch. Dasselbe gilt beim Kopieren und bei Aufgaben.
5. **Befund der unabhängigen Prüfung,** nur einer, „gering“, behoben: G1: Für das Kopieren und für Aufgaben fehlte der Test zu Nr. 4; der Code stimmte schon.

## 2026-12-31 „Das Spiel ist schon gestartet.“ bleibt stehen (#80)

Für BRT-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #80.

### Von der KI entschieden

1. **Scheitert Tauschen, Zurückholen, Füllen oder Leeren, weil das Spiel inzwischen gestartet ist, wechselt die Seite von selbst zum laufenden Spiel** und sagt oben, warum. Ist es sogar schon vorbei, gilt dasselbe mit „Dieses Spiel ist schon vorbei.“ Der Satz bleibt stehen, bis man das Spiel verlässt, wie bei #79.
2. **Bei einem offenen Fenster wechselt die Seite erst, wenn man es schließt.** So bleibt Eingetipptes lesbar.
3. **Jede andere Meldung bleibt, bis die nächste Änderung gelingt,** auch eine Einstellung. Bisher löschte das Neuladen sie sofort.
4. **Nur den Text eines Felds zu korrigieren gelingt auch nach dem Start** (BRT-05), auch auf einer Seite, die den Start noch nicht kennt. Dann gibt es keine Meldung, und die Seite wechselt beim nächsten Zurückkehren in die App.
5. **Befunde der unabhängigen Prüfung,** keiner „hoch“, alle behoben: M1 (mittel): Wechselte man bei offenem Fenster kurz die App, waren Fenster, Text und Meldung weg; kam die Ablehnung erst nach dem Wechsel zum laufenden Spiel an, fehlte die Meldung. M2 (mittel): War die Aufgabe auf dem anderen Gerät schon vor dem Start weg, stand beim Füllen und Tauschen weiter „Das hat nicht geklappt“. M3 (mittel): Ging ein wartender Haken aus einem anderen Spiel hinaus, verschwand die Meldung. G1 und G2 (gering): zwei fehlende Tests und ein schwer lesbarer Kommentar.

## 2027-01-01 Eine späte Antwort lässt das offene Fenster in Ruhe (#76)

Für BRT-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #76. Ergänzt „‚Das Spiel ist schon gestartet.‘ bleibt stehen (#80)“, Nr. 3, um Meldungen zu einem schon geschlossenen Feld.

### Von der KI entschieden

1. **„Abbrechen“ bleibt während des Speicherns antippbar.** Was schon unterwegs war, wird gespeichert; die Antwort ändert nur noch das Brett, nie das Fenster, das inzwischen offen ist. Das gilt auch beim Korrigieren nach dem Start.
2. **Scheitert es erst danach, steht die Meldung mit der Nummer des Felds am Brett,** z. B. „Feld 2: Keine Verbindung. …“. Sie bleibt, bis dieses Feld gespeichert ist oder, nachdem man sie sehen konnte, eine andere Änderung am Brett gelingt, nach dem Start auch ein Haken. Eine Einstellung nimmt sie nicht weg, denn über den Einstellungen sieht man sie nicht.
3. **Öffnet man dasselbe Feld wieder, bevor die Antwort da ist, wartet „Speichern“ auf sie;** tippen kann man schon. Sonst könnte die ältere Eingabe die neuere überholen. Was man dort nicht angefasst hat, zeigt danach den gespeicherten Stand.
4. **Tauschen, „Zurückholen“ und „Spiel starten“ warten, solange noch ein Feld gespeichert wird.** Sonst könnte eine ältere Eingabe eine neuere überholen, oder das Spiel liefe mit dem alten Text, ohne dass man es erfährt. Andere Felder füllen geht weiter.
5. **Befunde der unabhängigen Prüfung,** keiner „hoch“, alle behoben: M1 und M2 (mittel): Nr. 4 galt noch nicht. G1 (gering): „Zurückholen“ nahm eine sichtbare Meldung nicht weg. G2 (gering): nach dem Start ein Haken auch nicht. G3 (gering): Eine späte Antwort beim Leeren konnte eine neuere Meldung zum Tauschen löschen.

## 2027-01-01 Namenslisten bei großer Schrift (#85)

Für NFA-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #85.

### Von der KI entschieden

1. **In der Rangliste steht der Name bei großer Schrift unter dem Platz,** über die ganze Breite. Daneben blieb auf dem iPhone SE so wenig Raum, dass Namen zu Säulen aus zwei, drei Buchstaben wurden.
2. **An „Mitspieler“ und „Entfernt“ ändert sich nichts.** Dort steht der Knopf seit #133 (Nr. 6) bei großer Schrift unter dem Namen; neu sind nur die Tests, die das absichern.
3. **Ein einzelnes sehr langes Wort darf neben dem Knopf getrennt werden,** auch wenn es in eine eigene Zeile passte. Sonst sähe die Liste bei normaler Schrift anders aus als bisher.

## 2027-01-01 „Neues Spiel“ bei großer Schrift (#84)

Für NFA-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #84.

### Von der KI entschieden

1. **Der Satz „Nötig sind … Aufgaben.“ rückt unter die kleine Brettvorschau, sobald daneben weniger Platz ist, als die Vorschau bei dieser Schrift eigentlich breit wäre.** So wird „Aufgaben.“ daneben nie zerrissen. Auf dem iPhone SE ist das schon etwas oberhalb der normalen Textgröße der Fall, auf breiteren iPhones später.
2. **Die Vorschau wächst mit der Schrift, aber höchstens bis zur Breite ihrer Karte.** Nur bei den größten Textgrößen ist sie dadurch kleiner als bisher.
3. **Bei der größten Textgröße darf auf dem iPhone SE „Aufga-ben.“ mit Trennstrich stehen.** Das Wort ist dort breiter als die Karte; eine kleinere Schrift würde denen nicht helfen, die sie groß brauchen.

## 2027-01-01 Wer die Seite verlassen hat, wird nicht mehr umgeleitet (#78)

Für BRT-01 und EIN-01; die Anforderungen selbst ändern sich nicht. Klärung und Szenarien im Issue #78.

### Von Sebastian entschieden

1. **Das angelegte Spiel oder der Beitritt bleibt,** auch wenn man vor der Antwort auf „Zurück“ getippt hat; es steht in „Meine Spiele“. Die App springt nur nicht mehr dorthin.

### Von der KI entschieden

1. **Das gilt für jede Seite der App, an einer gemeinsamen Stelle.** Eine Antwort darf die Seite nur wechseln, solange die Seite noch offen ist, auf der man getippt hat. Das schließt „Als Vorlage kopieren“ und „Name ändern“ ein, wo derselbe Fehler steckte.
2. **Scheitert es, nachdem man die Seite verlassen hat, kommt keine Meldung.** Wer zurückgeht, wollte es nicht mehr.

## 2027-01-01 Fehlversuche verschwinden von selbst (#59)

Damit gilt wieder, was unter 2026-12-05 „Einladen und Beitreten (#36)“, Nr. 5 und 13 steht; an der Frist ändert sich nichts. Klärung und Szenarien im Issue #59.

### Von der KI entschieden

1. **Die Datenbank löscht Fehlversuche mit Einladungscodes alle 5 Minuten selbst,** auch wenn niemand mehr einen Code prüft. So ist jeder spätestens nach 20 Minuten weg.
2. **Gelöscht wird weiterhin auch beim Prüfen eines Codes.** Die Sperre hängt so nicht davon ab, dass der Zeitplan läuft.
3. **Grenze:** Schläft die Datenbank (kostenlose Stufe, `docs/betrieb.md`), läuft auch der Zeitplan nicht. Was in den letzten Minuten davor dazukam, verschwindet erst kurz nach dem Wecken.

## 2027-01-01 Telefonnummern ablehnen (#96)

Klärung und Szenarien im Issue #96.

### Von Sebastian entschieden

1. **Die Datenbank lehnt Telefonnummern bei Konten ab,** mit einer weiteren Regel in der Tabelle `auth.users` („#57, #78 und #96 bitte wie empfohlen“, 31.12.2026, Chat; Protokoll im Issue).

### Von der KI entschieden

1. **Dieselbe Art Regel wie bei #56 und #92** (Migration `20270101130000_reject_phone.sql`), auch für noch unbestätigte Nummern und beim Anlegen eines Kontos. Anders als bei #92 gilt sie auch für die Verwaltung mit dem geheimen Schlüssel: Bingo braucht nirgends eine Nummer.
2. **Schon gespeicherte Nummern bleiben unberührt.** Betroffene können sich weiter anmelden, und die Nummer lässt sich entfernen.
3. **Risiko wie bei #56 und #92:** Die Tabelle gehört Supabase; `docs/betrieb.md`, „Wenn etwas schiefgeht“, nennt den Befehl zum Abschalten.
4. **Datenschutzerklärung der Vereinsseite nicht betroffen:** Es wird weniger gespeichert, nicht mehr.

## 2027-01-01 Eine Aufgabe ändern, die auf einem anderen Gerät geleert wurde (#150)

Für BRT-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #150. Ergänzt „Eine späte Antwort lässt das offene Fenster in Ruhe (#76)“, Nr. 3.

### Von der KI entschieden

1. **Ist das Feld noch frei, wird das Eingetippte dort gespeichert,** ohne Meldung. Ob es frei ist, entscheidet die Datenbank im selben Schritt, nicht der Stand auf dem Handy.
2. **Steht dort eine andere Aufgabe, bleibt sie,** und im Fenster steht „Auf diesem Feld steht inzwischen eine andere Aufgabe.“ Das Brett dahinter lädt dabei neu.
3. **Ein offenes Fenster bleibt bei der Aufgabe, mit der es geöffnet wurde,** auch wenn das Brett dahinter neu lädt, z. B. nach einem Wechsel der App. Bisher überschrieb „Speichern“ dann ungefragt die Aufgabe vom anderen Gerät. Was dieses Gerät selbst noch gespeichert hat, übernimmt das Fenster weiter (#76).
4. **Hat man das Feld am anderen Gerät getauscht statt geleert, bleibt es vorerst beim bisherigen Verhalten:** Geändert wird die Aufgabe auf ihrem neuen Feld. Dass das Brett dabei bis zum Neuladen falsch aussieht, ist ein eigener Fehler (#168).
5. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): Kam eine zweite späte Antwort für ein anderes Feld, vergaß das offene Fenster das eben Gespeicherte. M2 (mittel): Ging beim Füllen nur die Antwort verloren, nannte das Fenster die eigene Aufgabe als doppelt. Beide behoben. M3 (mittel, schon vorher vorhanden): Nr. 4. G1 (gering): zwei Tests fehlten.

## 2027-01-01 Titel oder Enddatum ändern, nachdem das Spiel auf einem anderen Gerät gestartet wurde (#156)

Für BRT-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #156.

### Von der KI entschieden

1. **Das Brett lädt im Hintergrund nach, ohne zusätzliche Meldung.** Die Änderung ist ja gelungen; gefehlt haben nur die Aufgaben auf dem Brett.
2. **Die Einstellungen bleiben dabei offen, und Eingetipptes bleibt stehen.** Bisher gingen sie zu, und das leere Brett erschien.
3. **Bis die Aufgaben da sind, steht statt des Bretts eine leere Karte, ohne Netz „Keine Verbindung …“ mit „Nochmal versuchen“.** Ist das Netz zurück, erscheint das Brett von selbst.
4. **Erfährt die App vom Start, weil man sie verlassen hat und zurückkehrt oder ein Funkloch endet, bleibt es beim bisherigen Verhalten:** Die Seite baut sich neu auf, und die Einstellungen gehen zu.
5. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): Kam nach dem Ändern des Titels noch eine späte Ablehnung vom Brett an, z. B. zum Tauschen, gingen die Einstellungen doch zu. Behoben. G1 (gering, schon vorher vorhanden): Vor dem Start fragt die App nach jeder gespeicherten Einstellung auch die Aufgaben neu ab, selbst wenn nur der Titel neu ist. Das bleibt: Man sieht nichts davon, und auf demselben Weg kommen Aufgaben vom anderen Gerät an.

## 2027-01-01 Spiel auf einem anderen Gerät gelöscht: „Zurück“ führt aus den Einstellungen hinaus (#152)

Für BRT-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #152. Ergänzt „Nach dem Spielende hält ungespeicherter Text nicht mehr in den Einstellungen fest (#79)“.

### Von der KI entschieden

1. **Scheitert das Speichern bei „Zurück“, weil es das Spiel nicht mehr gibt, geht es zu „Meine Spiele“.** Das Eingetippte fällt weg, denn zu einem gelöschten Spiel lässt sich nichts mehr speichern. Ob es das Spiel noch gibt, entscheidet die Datenbank; ohne Antwort gilt Nr. 5 von #79.
2. **Es kommt keine zusätzliche Meldung,** wie beim Löschen eines schon gelöschten Spiels (#60).
3. **Bei „Als Vorlage kopieren“ bleibt die Seite mit der Meldung stehen,** denn es gibt nichts mehr zu kopieren. „Zurück“ führt danach in jedem Fall hinaus, auch wenn man inzwischen den alten Titel wieder eingetippt hat.
4. **Befunde der unabhängigen Prüfung,** keiner „hoch“, beide behoben: M1 (mittel): Tippte man bei langsamem Netz auf „Zurück“ und gleich danach auf eine Mitteilung zu einem anderen Spiel, öffnete sich dieses zweimal. G1 (gering): Ein Test für „Zurück“ ohne Netz nach „Als Vorlage kopieren“ fehlte.

## 2027-01-01 Eine Aufgabe ändern, die auf einem anderen Gerät getauscht wurde (#168)

Für BRT-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #168. Ersetzt „Eine Aufgabe ändern, die auf einem anderen Gerät geleert wurde (#150)“, Nr. 4, soweit es um das falsch aussehende Brett geht.

### Von der KI entschieden

1. **Der neue Text folgt der Aufgabe auf ihr neues Feld, ohne Meldung.** Nach dem Speichern lädt das Brett neu, aber nur, wenn die Aufgabe woanders liegt als hier gezeigt.
2. **Bis das Brett neu geladen ist, bleibt das Fenster offen,** höchstens 5 Sekunden. „Speichern und weiter“ öffnet das nächste Feld erst danach; sonst ginge es womöglich mit einer Aufgabe auf, die dort nicht mehr steht.
3. **Scheitert das Neuladen, geht das Fenster zu, auch bei „Speichern und weiter“.** Gespeichert ist schon; das Brett zeigt die Aufgabe mit dem neuen Text so lange auf dem alten Feld und dazu „Keine Verbindung …“. Ist das Netz zurück, stimmt es von selbst.
4. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): Lud das Brett bei langsamem Netz zwischen „Speichern“ und der Antwort neu, konnte ein belegtes Feld wieder leer aussehen. M2 (mittel): Speicherte man während des Nachladens ein anderes Feld, zeigte es danach wieder den alten Text. Beide behoben. G1 (gering): Was man nach „Speichern“ im noch offenen Fenster weitertippt, geht verloren. Das bleibt wie bisher: Gespeichert wird der Stand beim Antippen. G2 (gering): Zwei Wartezeiten im Test zu G163 wurden mit der Korrektur länger; geprüft wird dasselbe.

## 2027-01-01 Überflüssiger Text beim eigenen Konto bleibt möglich (#163)

Frage, Möglichkeiten und Antwort im Issue #163. Wer sich technisch auskennt, kann an der App vorbei beim eigenen Konto beliebigen Text ablegen (Zusatzangaben, `auth.users.raw_user_meta_data`). Bingo zeigt ihn nie an und braucht ihn nicht.

### Von Sebastian entschieden

1. **Es bleibt, wie es ist; die Datenbank lehnt diesen Text nicht ab** („So lassen“, 01.01.2027, Chat; Protokoll im Issue). Grund: Der Anmeldedienst von Supabase schreibt in dasselbe Feld eigene Angaben. Eine zu strenge Regel könnte kurz vor dem Urlaub das Anmelden für alle stören, und der Nutzen ist klein: Betroffen ist nur das eigene Konto, andere sehen den Text über die App nicht, und niemand kommt dadurch in ein fremdes Konto. Übrig bleibt, dass jemand absichtlich eigene Angaben oder viel Text bei sich ablegen könnte. Anders als bei Telefonnummern (#96) gibt es deshalb keine weitere Regel in `auth.users`.

## 2027-01-01 Etwas ändern, während nach dem Start noch geladen wird (#166)

Für EIN-02; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #166. Schränkt „Ohne Netz: App öffnen mit letztem Stand (#40)“, Nr. 4, ein: siehe Nr. 3.

### Von der KI entschieden

1. **Was vor einer eigenen Änderung gelesen wurde, ersetzt die Anzeige nicht; die App lädt dann noch einmal.** Das gilt für jede Änderung, z. B. auch am Titel, und immer, wenn sich ein schon offenes Spiel ganz neu lädt, also auch nach „Spiel beenden“.
2. **Ist die Antwort auf eine Änderung noch unterwegs, erscheint das laufende Spiel trotzdem.** Sobald die Änderung gelungen ist, lädt die Seite ihre Teile nach, und die Anzeige stimmt; offene Einstellungen bleiben offen. Nicht gewählt: auf die Antwort warten, denn eine hängende Antwort hielte das laufende Spiel auf (#80, unabhängige Prüfung M1).
3. **Der auf dem Handy gespeicherte Stand ersetzt ein schon offenes Spiel nur, wenn er nach der letzten eigenen Änderung geladen wurde.** Sonst bleibt bei schlechtem Netz nach dem Start das Spiel in Vorbereitung stehen, mit dem Hinweis „Ohne Netz“, bis das laufende Spiel geladen ist.
4. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): Blieb außerdem eine zweite Änderung ganz ohne Antwort, lud die Seite nach der gelungenen nicht nach. M2 (mittel): Ein schon gespeichertes laufendes Spiel wurde bei schlechtem Netz zurückgehalten. Beide behoben. G1 (gering): Ein Test für „Spiel beenden“ fehlte; er ist ergänzt.

## 2027-01-01 Abriss beim Zurückspielen einer Sicherung (#164)

Für NFA-03; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #164.

### Von der KI entschieden

1. **Ob „riss ab“ oder „Keine Verbindung“ dasteht, hängt nur davon ab, ob die Verbindung schon stand.** Das Kürzel des Fehlers taugt dafür nicht: Je nachdem, wie viel gerade unterwegs ist, meldet das System denselben Abriss verschieden.
2. **Legt die Gegenseite schon beim Aufbau auf,** heißt es „Keine Verbindung zur Datenbank (beim Aufbau abgebrochen)“. Bisher stand dort „riss ab“.
3. **Nennt die Datenbank selbst einen Grund,** bevor sie die Verbindung beendet, steht weiter dieser Grund da („Die Datenbank meldet …“), denn er hilft mehr.

## 2027-01-01 Spiel auf einem anderen Gerät gelöscht, nichts ungespeichert: „Zurück“ führt auch dann hinaus (#171)

Für BRT-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #171. Ergänzt „Spiel auf einem anderen Gerät gelöscht: „Zurück“ führt aus den Einstellungen hinaus (#152)“.

### Von der KI entschieden

1. **„Zurück“ wartet nicht auf die Datenbank.** Die App geht sofort zum Spiel und sieht im Hintergrund nach, ob es das Spiel noch gibt. Bei langsamem Netz ist das gelöschte Spiel deshalb noch kurz zu sehen.
2. **Nur wenn die Datenbank sicher sagt, dass es das Spiel nicht mehr gibt, geht es zu „Meine Spiele“,** ohne zusätzliche Meldung. Bei einem Fehler oder ohne Antwort bleibt man im Spiel.
3. **Wer entfernt wurde, landet auf demselben Weg bei „Meine Spiele“.** Für ihn antwortet die Datenbank genauso wie bei einem gelöschten Spiel; beim Zurückkehren in die App ist es schon so (#40, G35). Dort steht dann wie sonst „Du wurdest aus diesem Spiel entfernt.“
4. **Befund der unabhängigen Prüfung,** nur einer, „gering“: G1: Der Test zu Nr. 3 löschte den Mitspieler direkt aus der Datenbank, statt ihn wie in der App zu entfernen, und übersah so die Meldung. Behoben; die App selbst war richtig.

## 2027-01-01 Prüfungen auf GitHub laufen gleichzeitig (#182)

Von Sebastian angeregt (Chat, 01.01.2027, Wortlaut im Issue #182). Reine Technik; an der App und daran, was geprüft wird, ändert sich nichts. Messwerte im Pull Request zu #182.

### Von der KI entschieden

1. **Vier Teile für die Rauchtests, einer für alles andere,** jeder auf einem eigenen Rechner mit eigener lokaler Datenbank. Mehr Teile lohnen sich kaum: Jeder braucht rund 2 Minuten, bis der erste Test läuft, und die übrigen Prüfungen dauern allein schon rund 5 Minuten.
2. **`pruefen` ist nur noch das Gesamtergebnis** und behält seinen Namen, weil er auf GitHub als Pflichtprüfung eingetragen ist. Rot ist es, sobald ein Teil nicht grün ist, auch bei einem abgebrochenen oder übersprungenen.
3. **Playwright verteilt die Testdateien selbst.** Verworfen: eine eigene Liste je Teil, denn dort ließe sich eine neue Testdatei vergessen.
4. **Befunde der unabhängigen Prüfung,** keiner „hoch“: M1 (mittel): Ein schon bekannter wackliger Test (#140, F10) machte seit der Aufteilung die meisten Läufe rot; siehe Nr. 5. G1 (gering): Ein später ergänzter Teil hätte im Gesamtergebnis vergessen werden können. G2 (gering): Die Tests bemerkten einen Filter oder eine Bedingung nicht, die Prüfungen weglassen. G3 (gering): Die Anleitung „Prüfungen rot“ führte zuerst zum falschen Eintrag. G1 bis G3 behoben.
5. **Dieser eine Test ist hier mit korrigiert, der Rest von #140 nicht.** Er wollte nach dem Flugmodus „Nochmal versuchen“ antippen, während die App sich schon selbst wieder verband und der Knopf verschwand. Jetzt zählt nur, dass die Meldung in 3 Sekunden weg ist. Erholt sich die App nicht, bleibt der Test rot.

## 2027-01-01 Wacklige Tests (#140, #178)

Reine Testtechnik; an der App ändert sich nichts. Klärung in den Issues, Messwerte im Pull Request.

### Von der KI entschieden

1. **Tests warten auf das Ereignis, nicht eine feste Zeit,** z. B. bis eine Anfrage wirklich an der Sperre der Datenbank wartet. Eine zu kurze Pause macht einen Test rot oder, schlimmer, er prüft unbemerkt nichts mehr.
2. **Die zweite Datenbank des Probelaufs nutzt die Anschlüsse 243xx statt 553xx.** Verworfen: ein zweiter Versuch, denn er verdeckt die Ursache nur.
3. **Ein Foto oder Video nach dem Spielende hat jetzt je zwei Tests,** einen in und einen nach der Nachfrist. Bisher hing es von der Uhrzeit des Laufs ab, welcher Fall geprüft wurde.
4. **Der Rauchtest G42 (#140, F11) bleibt, wie er ist.** Beim Nachstellen zeigte sich eine Lücke in der App; sie hat ein eigenes Issue (#188).
5. **Befunde der unabhängigen Prüfung,** fünf, alle „gering“: G1: Beim Video hing derselbe Test an der Uhrzeit, siehe Nr. 3. G2: Die Korrektur zu F8 hatte selbst ein Zeitfenster von einer Sekunde. G3: An weiteren Stellen wurde das erwartete Datum erst nach dem Beenden berechnet. G4: Ein Kommentar war zu allgemein. G5: Ein Test in `ohne-netz.spec.ts` hatte die Reihenfolge aus F13. Alle behoben; nur Tests, die „heute“ selbst prüfen, können genau um Mitternacht noch rot werden.

## 2027-01-01 Ein gemeinsamer Stand je Spiel (#185, #173, #177, #188)

Für EIN-02, BRT-05 und SPL-02; die Anforderungen selbst ändern sich nicht. Klärung und Szenarien in den vier Issues. Ersetzt in „Spiel starten und Felder ohne Nachweis abhaken (#6)“ den zweiten Satz von Nr. 7.

**Wann die offene Spielseite nachsieht** (Sebastian am 01.01.2027, Protokoll in #185): beim Zurückkehren in die App, wenn das Netz zurück ist, nach jeder Antwort auf eine eigene Änderung und beim Antippen von „Brett“, „Rangliste“ oder „Verlauf“. Nie in festen Abständen, denn das kostete Akku und mobile Daten.

### Von der KI entschieden

1. **Alle Teile der Spielseite lesen aus einem Stand, und geladen wird immer alles zusammen** (`src/lib/gameStore.ts`). Vorher hielt jeder Teil seine eigene Kopie, und immer wieder wurde eine vergessen. „Brett von Ben“ bleibt eine eigene Seite mit eigenem Stand.
2. **Jeder Ladevorgang hat eine Nummer.** Eine ältere Antwort ersetzt nie eine neuere, und was vor einer eigenen Änderung gelesen wurde, wird noch einmal geladen.
3. **Auch eine Ablehnung der Datenbank lässt die Seite nachsehen.** Sie heißt fast immer, dass sich anderswo etwas geändert hat.
4. **Wechselt die Seite, weil das Spiel gestartet oder vorbei ist, wartet sie auf offene Fenster und einen angefangenen Text** (`src/lib/heldPage.ts`). Lehnt die Datenbank etwas in den Einstellungen ab, bleiben auch sie mit der Meldung offen, bis man sie schließt. Alles andere erscheint sofort dahinter.
5. **Gespeichert wird nur, was sich gegenüber dem Öffnen des Fensters geändert hat,** je Angabe einzeln: Wer nur den Nachweis ändert, setzt den Text vom anderen Gerät nicht zurück.
6. **Der Name in „Tom bereitet das Brett noch vor.“ kommt aus der Mitspielerliste** statt aus einer eigenen Abfrage.
7. **Scheitert ein Foto, Video oder eine Korrektur, während die Seite zum beendeten Spiel wechselt, steht die Meldung danach oben im Spiel,** wie bei #177. Sonst sähe sie niemand.
8. **Befunde der unabhängigen Prüfung,** acht: Befund 1 (hoch): Verließ Safari das Titelfeld beim Antippen von „Zurück“ nicht, blieb nach „Spiel starten“ die Vorbereitung stehen. Befund 2 (mittel): siehe Nr. 7. Befund 3 (mittel): Eine hängende Antwort schaltete das Nachladen nach eigenen Änderungen ab. Befund 4 (mittel): Nach einer Ablehnung beim Verlassen der Einstellungen wurde nicht nachgesehen. Befund 5 (mittel): Tauschen auf einem verkleinerten Brett nannte manchmal noch die Fehlernummer. Befund 6 (gering): Beschreibung und Nr. 4 waren unvollständig. 1 bis 6 behoben. Befund 7 (gering): Beim Zurückkehren lädt die App alles zweimal; das bleibt, weil vorhandene Tests die Zahl der Abfragen festhalten. Befund 8 (gering): Es gibt nur Browsertests, keine Tests der einzelnen Bausteine; das bleibt, denn die Fehler entstehen im Zusammenspiel mit Browser und Datenbank. Die zweite Prüfung, nur zu Befund 1, fand zwei Reste (beide mittel), behoben: Ein nicht speicherbarer Titel konnte samt Meldung verschwinden, und ein leeres „Ablehnen“ hielt das beendete Spiel auf.

## 2027-01-01 Belegter Anschluss und Rauchtest G155 (#189, #191)

Reine Technik der Prüfungen; an der App ändert sich nichts. Klärung in den Issues, Messwerte im Pull Request.

### Von der KI entschieden

1. **Die Prüfungen auf GitHub reservieren die Anschlüsse der Testdatenbank, bevor irgendetwas anderes läuft.** Verworfen: andere Anschlüsse, denn die beträfen auch Anleitung, Programme und Tests auf dem Mac; ein zweiter Startversuch, denn er verdeckt die Ursache nur.
2. **Der Rauchtest G155 tippt den zweiten Titel Taste für Taste.** Ergänzt „Wacklige Tests (#140, #178)“, Nr. 1: Ein Ereignis zum Abwarten gibt es hier nicht, denn die Seite zeigt nirgends, dass das Enddatum gespeichert ist. Verworfen: das Eintippen wiederholen, bis es klappt, denn dann bliebe unbemerkt, wenn die App wirklich Text verlöre.

## 2027-01-01 Videos nach einem Abbruch weiter hochladen, Bildschirm dabei anlassen (#74)

Für OFF-01 und NAW-02; die Anforderungen selbst ändern sich nicht. Klärung und Szenarien im Issue #74. Ergänzt „Ohne Netz: Warteschlange für Haken, Fotos, Videos und Anfragen (#41)“, besonders Nr. 3 und 7.

**Von Sebastian entschieden** (01.01.2027, Protokolle in #74):

- Beides kommt, das Fortsetzen und der Bildschirm.
- Ausnahme bei den Rechten, hingenommen: Wer die geheime Adresse eines angefangenen Hochladens kennt, kann Größe, Stand, Dateityp und Dateinamen abfragen, auch ohne Anmeldung, aber nicht das Video. Der Speicher von Supabase prüft dabei keine Zugriffsregeln. Die Adresse enthält lange Zufallskennungen, liegt nur auf dem eigenen Handy, und die App zeigt sie nirgends an. Fortsetzen, Abbrechen und Ansehen sind abgelehnt.

### Von der KI entschieden

1. **Kein Zusatzpaket:** Anlegen, Nachfragen und Weitersenden sind drei einfache Anfragen (`src/lib/resumable.ts`).
2. **Stücke von 6 MB,** weil Supabase das laut Suchergebnissen so verlangt. Kleinere verlören bei einem Abbruch weniger, wären aber auf eigene Gefahr.
3. **Gemerkt wird nur die Kennung des angefangenen Hochladens,** beim Eintrag der Warteschlange; sie verschwindet mit ihm. Wie viel schon da ist, fragt die App immer den Speicher.
4. **Meldet der Speicher „alles da“, legt die App noch einmal an, statt es zu glauben.** Er sagt das auch, wenn er die Stücke schon weggeräumt hat. Liegt das Video wirklich fertig da, lehnt er das Anlegen ab, und es ist nichts doppelt gesendet.
5. **Der alte Weg in einem Stück bleibt als Ausweg:** wenn der Speicher das Verfahren ablehnt, wenn er bei einem Stück zweimal gestört ist und wenn ein zweites Fenster der App dasselbe Video gerade sendet. Sagt der Speicher „nicht erlaubt“, versucht die App ihn nicht; das Ergebnis wäre dasselbe, nur mit mehr Datenvolumen.
6. **Die Karte eines wartenden Videos zeigt beim Senden jetzt die Prozentzahl** mit dem vorhandenen Satz „Video wird hochgeladen … 62 %“. Vorher stand dort nur „Wird gesendet …“, und man hätte nicht gesehen, dass es weitergeht.
7. **Der Bildschirm darf ausgehen, wenn 10 Sekunden nichts vorangeht.** Nach einem Abbruch zählt Fortschritt erst nach 3 Sekunden oder wenn der Speicher etwas bestätigt: Den ersten Schwung nimmt auch ohne Netz das Gerät selbst an, und sonst bliebe der Bildschirm bei einem Hänger durch die ständigen neuen Versuche an.
8. **Gemessen an der lokalen Supabase** (Speicher 1.103.0, 01.01.2027): Der Speicher behält auch ein halbes Stück, mit der lokalen Ablage wie mit der, die Supabase im Betrieb nutzt (S3, nachgestellt). Der Vermittler davor sammelt lokal aber erst das ganze Stück; dort geht das angefangene verloren, und eine eigene Aufnahme bis 6 MB beginnt von vorn. Wie es auf dem echten Supabase ist, ist nicht geprüft.
9. **Datenschutzerklärung der Vereinsseite betroffen:** Angefangene Videos liegen für kurze Zeit bei Supabase; ansehen kann sie niemand. Eine feste Löschzeit ließ sich nicht belegen. Das zieht `sebivtt/scpp-homepage#151` nach.
10. **Befunde der unabhängigen Prüfung,** drei, keiner „hoch“: Befund 1 (mittel): Meldete man sich ab, während ein Video gerade hochlud, schickte die App es noch einmal ganz von vorn, umsonst. Befund 2 (mittel): Hatte der Speicher alles, konnte die Datei aber nicht eintragen, hielt die App das Video für fertig, und es fehlte; das widersprach Nr. 4. Befund 3 (gering): Zwei Kommentare nannten die falsche Datei. Alle behoben.

## 2027-01-01 Bedienung mit VoiceOver, Handschuhen und großer Schrift (#87)

Klärung und Szenarien im Issue #87. Für NFA-01 und NFA-05.

### Von der KI entschieden

1. **44 Punkte für alles zum Antippen, auf allen Seiten gemessen,** auf 320 und 390 Punkten Breite, auch bei kleinster und großer Textgröße. Ausgenommen sind nur die Felder des Bretts. Die Namen in der Rangliste und die Links der Fußzeile sehen aus wie bisher; nur ihre Fläche ist größer.
2. **Schalterzeilen stehen ohne weiteren Abstand untereinander,** weil ihr Rand schon zur Fläche gehört. So werden die Einstellungen nur wenig länger.
3. **Der Fokus kehrt nur zurück, wenn er sonst nirgends stünde.** Ist inzwischen etwas anderes offen, bleibt er dort. Die Seite rollt dabei nicht.
4. **Bei 6×6 und 7×7 liest VoiceOver die ganze Aufgabe vor.** So stand es schon in 2026-12-05 „Brett füllen (#33)“, Nr. 11; die App wich davon ab.
5. **Die Ränder des iPhones stehen in eigenen Variablen,** damit Tests sie nachstellen können. Der Testbrowser kennt keine Aussparung.

## 2027-01-01 Für Neulinge und in der Sonne (#186)

Klärung und Szenarien im Issue #186. Ergänzt 2026-12-30 „Schrift in den Feldern des Bretts (#86)“ und ändert SPL-03.

**Von Sebastian entschieden** (01.01.2027, Protokoll in #186): Hat bis zum Spielende niemand ein Feld erledigt, gewinnt niemand. Das gilt für Endstand, „Meine Spiele“ und die Mail nach dem Spielende. SPL-03 bekommt dazu den Satz „Hat niemand ein Feld erledigt, gibt es keinen Sieger.“.

### Von der KI entschieden

1. **Kurz ist eine Aufgabe, wenn sie in sichtbar größerer Schrift ganz und ohne Trennung ins Feld passt.** Das misst die App je Feld nach (`src/pages/CellText.tsx`); eine feste Zahl von Zeichen träfe es nicht, weil Wortlängen, Zeichen und Haken mitzählen. Die Buchstaben stehen dann etwas enger, wie bei kurzen Stichwörtern. Passen nicht mindestens 10 % mehr, bleibt die Schrift, wie sie war; ebenso bei Aufgaben, die schon bisher mit „…“ endeten.
2. **Fremde Bretter bleiben, wie sie sind,** ebenso 6×6 und 7×7. Die größere Schrift gibt es auf dem eigenen Brett und vor dem Start.
3. **„Frei“ wächst mit,** sonst stünde es als Einziges klein zwischen den großen.
4. **Die Spielregel schiebt das Brett nach unten, bis man ein Feld hat.** Solange passt ein 5×5-Brett mit Anfragen, Gewinner und Hinweis nicht mehr ganz ins Bild; danach wieder. Ergänzt 2026-12-31 „Anfragen und Home-Bildschirm-Hinweis als Zeilen (#135)“.
5. **Ohne Sieger kommt die Mail nach dem Spielende trotzdem,** falls es noch Fotos oder Videos zu sichern gibt.
6. **Datenschutzerklärung der Vereinsseite nicht betroffen:** keine neuen Daten, Orte, Fristen oder Empfänger.

## 2027-01-02 Mindestfassung von iOS und anderen Browsern (#72)

Klärung und Szenarien im Issue #72. Für NFA-01.

**Von Sebastian entschieden** (01.01.2027, Protokoll in #72): Pisten-Bingo läuft ab iOS 16.4; ältere Geräte werden nicht unterstützt und lesen das.

### Von der KI entschieden

1. **Die Mindestfassung ist beim Bauen fest eingetragen:** die heutige Voreinstellung von Vite (dem Werkzeug, das die App baut). Liste: `docs/betrieb.md`, „Welche Geräte und Browser“.
2. **Erkannt wird ein alter Browser daran, was er nicht kann,** nicht an seinem Namen. So trifft der Satz nie ein neues Gerät, auch nicht in Messengern. Nur welcher der beiden Sätze erscheint, hängt am Namen.
3. **Auf einem zu alten Browser startet die App auch dann nicht, wenn sie vielleicht ginge.** Sonst fiele erst mitten im Spiel etwas aus.

## 2027-01-02 Meldungen und Laden (#83)

Klärung und Szenarien im Issue #83. Ergänzt 2026-12-30 „Ohne Netz: App öffnen mit letztem Stand (#40)“ und ändert 2026-12-04 „Anmeldung (#3)“ nur darin, wie lange eine angefangene Anmeldung auf dem Gerät liegt.

### Von der KI entschieden

1. **Überall derselbe Ablauf** (`docs/gestaltung.md`, „Laden“), auch auf der blauvioletten Seite gleich nach dem Öffnen: Dort hängt die App bei schwachem Netz zuerst.
2. **„Lädt …“ bleibt nach dem Antippen mindestens eine halbe Sekunde stehen.** Ohne Netz scheitert der Versuch sofort, und der Tipp wirkte sonst wie verschluckt.
3. **Kommt die Antwort auf den ersten Versuch an, während der zweite läuft, erscheint sie.** Eine ältere ersetzt nie eine neuere, und ihr Scheitern meldet die App dann nicht mehr.
4. **Wer auf „Tom bereitet das Brett noch vor.“ schaut, bekommt beim Zurückkehren die Meldung mit Knopf,** wenn das Nachsehen scheitert. Wer schon ein Brett in Vorbereitung sieht, weiterhin nicht.
5. **Angefangene Anmeldung:** Der Code gilt eine Stunde, die Mail-Adresse bleibt bis 24 Stunden eingetragen. Gelöscht wird sie beim nächsten Öffnen danach; von selbst kann eine geschlossene App nichts löschen. Liegt der Code wegen einer verstellten Uhr in der Zukunft, zählt er ab dem Öffnen.
6. **Solange ein Link aus der Mail geprüft wird, bleibt es bei „Lädt …“ ohne Knopf.** Der Link gilt nur einmal; ein neuer Versuch brächte ihn um.
7. **Datenschutzerklärung der Vereinsseite nicht betroffen:** Die Mail-Adresse liegt kürzer als bisher auf dem Gerät, sonst ändert sich nichts.
8. **Befunde der unabhängigen Prüfung,** keiner „hoch“, alle behoben. Befund 1 (mittel): „Keine Verbindung“ konnte unter einem frisch geladenen Brett stehen. Befund 2 (mittel): Bei „Brett von Ben“ hielt der gespeicherte Stand eine frische Antwort auf. Befund 3 (mittel): siehe Nr. 6. Befund 4 (mittel): Lag die App nur im Hintergrund, blieb die Mail-Adresse länger als 24 Stunden. Befund 5 (gering): Die Beschreibung des Pull Requests fehlte noch.

## 2027-01-02 Verlauf mit kleinen Vorschaubildern (#137)

Für NAW-05; die Anforderung selbst ändert sich nicht. Klärung und Szenarien im Issue #137, das Aussehen in `docs/gestaltung.md`, „Foto und Verlauf“.

### Von der KI entschieden

1. **Kleines Bild heißt nur kleiner gezeigt, nicht kleiner geladen.** Eigene kleine Bilddateien gibt es weiterhin nicht (2026-12-29 „Anleitung für den Urlaub (#69)“, Nr. 5); der Verbrauch an Datenvolumen bleibt, wie er war.
2. **Die Einträge stehen enger.** So passen auf 390 × 844 auch dann fünf ganz ins Bild, wenn „Meine Fotos und Videos sichern“ und der Hinweis zum Home-Bildschirm darüber stehen. Braucht der Text neben dem Bild drei oder mehr Zeilen, etwa bei langen Aufgaben oder mit „bestätigt von Ben“, sind es weniger.
3. **Kommt nur das Bild nicht an, klappt der Platz dafür weg und der Satz steht unter dem Text.** Dabei rücken die Einträge darunter einmal; im kleinen Quadrat wäre der Satz nicht zu lesen.
4. **Dabei behoben:** „Das Foto lädt gerade nicht.“ und „Das Video lädt gerade nicht.“ standen im hellen Design weiß auf weiß, wenn nur das Bild selbst fehlte; beim Video galt das auch für die Karte eines Felds, und dort stand die Länge auf dem Satz.
5. **Befund der unabhängigen Prüfung,** nur einer, „gering“, behoben: Die engeren Zeilen aus Nr. 2 wirkten noch nicht, der fünfte Eintrag passte nur knapp.

## 2027-01-02 „Neues Spiel“ kürzer (#138)

Für BRT-01 bis BRT-04 und BRT-06; die Anforderungen selbst ändern sich nicht. Klärung und Szenarien im Issue #138.

### Von der KI entschieden

1. **„Weitere Einstellungen“ ist anfangs immer zu,** auch beim zweiten Spiel, und fasst nicht zusammen, was darin gilt. Bis zum Start lässt sich alles noch ändern; die Brettvorschau zeigt das Freifeld auch zugeklappt.
2. **Eine Meldung zu einer Einstellung darin klappt den Bereich auf.** Danach darf man ihn wieder zuklappen; die nächste Meldung öffnet ihn erneut. Heute gibt es keine solche Meldung, ein Test stellt sie nach.

## 2027-01-02 Betrieb aufgeräumt, Bingo ruht nach dem Urlaub, Testbrowser aus dem fertigen Abbild (#63, #70, #180, #192)

Für NFA-02, NFA-03 und NAW-06; die Anforderungen selbst ändern sich nicht. An der App ändert sich für Spielende nichts.

### Von Sebastian entschieden (Chat, 01.01.2027, Protokolle in #63 und #70)

1. **Bingo ruht nach dem Urlaub** („Ruhen lassen“), bis es vor dem nächsten Winter geweckt wird. Konten und Spielstände bleiben so lange in der schlafenden Datenbank. Listen dafür: `docs/betrieb.md`, Erinnerung: #200.
2. **GitHub hindert ihn weiterhin nicht daran, einen roten Pull Request zu übernehmen** („So lassen“).

### Von der KI entschieden

1. **Drei Sicherheitsregeln in `public/_headers`, keine weitergehende Inhaltsregel.** Grund: Sie könnte Fotos, Videos oder den Start ohne Netz lahmlegen. Jede Vorschau prüft, ob die Regeln wirklich ankommen. Der Service Worker lässt die Datei aus, weil Cloudflare sie nicht ausliefert.
2. **Die Vorschau wartet weiterhin nicht auf die Prüfungen** (2026-12-03 „Betrieb (#2, #21)“, KI Nr. 5, gilt weiter). Grund: Sie käme sonst rund zehn Minuten später.
3. **`overrides` für `ws` bleibt** (2026-12-03 „Betrieb (#2, #21)“, KI Nr. 8). Grund: Auch das neueste `wrangler` 4.177.0 bringt `ws` 8.23.1 mit, und seit Dezember sind dafür neue Lücken bekannt, behoben erst in 8.23.4. Deshalb bleibt auch `wrangler` bei 4.166.0. Entfernen, sobald `npm audit` ohne den Eintrag nichts meldet.
4. **Zeitgrenzen großzügig:** 60 Minuten beim Veröffentlichen (üblich ist eine), damit eine Datenbankänderung nie mittendrin abgebrochen wird.
5. **Migrationen in falscher Reihenfolge werden umbenannt,** nicht mit `--include-all` eingespielt. Die Regel, dass Migrationen in `main` nie geändert werden, gilt hier nicht, weil die echte Datenbank die Datei noch nicht kennt.
6. **Verstummte Datenbank beim Zurückspielen: Das Programm fragt alle 10 Sekunden über eine neue Verbindung nach,** ob die Datenbank an der eigentlichen noch arbeitet, und gibt spätestens nach 2 Minuten ohne Lebenszeichen auf. Grund: Während eines langen Schritts kann die eigentliche Verbindung nichts sagen, und eine Zeitgrenze je Schritt bräche große Sicherungen ab. Verworfen: nur `keepAlive`; es merkt nicht jeden Ausfall. Große Tabellen gehen in Stücken von rund 500 kB hinüber, damit auch ein langsames Hochladen als Fortschritt zählt. Ist ein Stück nach 80 Sekunden noch nicht angekommen, gilt das Netz als ausgefallen.
7. **Die Datenbank gibt nach einem Abriss selbst auf,** sonst bliebe alles gesperrt. Hält ein früherer Versuch die Tabellen trotzdem noch, endet der nächste nach höchstens 4 Minuten mit einer Meldung, statt ohne Auskunft zu hängen.
8. **Befunde der unabhängigen Prüfung,** keiner „hoch“, alle behoben. Befund 1 (mittel): War nur die eigentliche Verbindung tot, wartete das Programm weiter. Befund 2 (mittel): Nach einem Abriss mitten im Hochladen hing der nächste Versuch. Befund 3 (gering): Schritt 1 der Ruheliste konnte fälschlich beruhigen. Befund 4 (vermutet): Supabase begrenzt womöglich, wie lange ein Befehl dauern darf; das Programm hebt die Grenze jetzt für sich auf.
9. **Testbrowser aus dem fertigen Abbild von Playwright,** in der Fassung aus `package-lock.json`. Nur die Browser laufen darin, die Tests wie bisher auf dem Rechner. Verworfen: Pakete zwischen den Läufen aufheben; GitHub wirft sie nach einer Woche ohne Lauf weg, im Urlaub also gerade dann, wenn es eilt. Das Abbild kommt von Microsoft, dem auch GitHub gehört, und sieht keine Zugangsschlüssel; deshalb genügt die Fassung als Angabe.

## 2027-01-02 Doku aufgeräumt, Rückfrage beim Start, Link zum Abschnitt „Bingo“ (#65, #193, #195)

In `docs/anforderungen.md` ändern sich zwei Sätze (ANM-02, Glossar „Gewinner“), beide nur im Wortlaut. Was erlaubt ist, bleibt gleich.

### Von Sebastian entschieden (Chat, 02.01.2027, Kommentare und Protokolle in den Issues)

1. **Die Rückfrage beim Start nennt Titel, Enddatum und die Texte der Aufgaben** als weiterhin änderbar, passend zu BRT-05 („ja“, #65).
2. **Glossar „Gewinner“:** Sieger nach Punkten nur, „falls jemand ein Feld erledigt hat“, passend zu SPL-03 („Ja, passt“, #65).
3. **ANM-02:** „Die Mail-Adresse sieht kein Mitspieler, nur der Betreiber.“ („Ja“, #193)
4. **Der Link „Datenschutz“ führt noch vor dem Urlaub direkt zum Abschnitt „Bingo“** („ja“, #195).

## 2027-01-02 Rechte in der Datenbank und Tests aufgeräumt (#61, #88)

Für Spielende ändert sich nichts. Klärung in den Issues.

### Von der KI entschieden (technisch)

1. **Den Namen des Erstellers sehen Mitspieler nur noch über die Regel für die Namen aller Mitspieler.** Die eigene Zugriffsregel aus 2026-12-05 „Brett füllen (#33)“, Nr. 14, entfällt: Der Ersteller ist immer Mitspieler.
2. **`tests/db/rechte.test.ts` nennt alle Rechte an Tabellen und alle Datenbank-Funktionen, die jemand über die Schnittstelle ausführen darf.** Eine neue Tabelle oder eine neue Funktion, die jemand ausführen darf, macht den Test rot, bis sie dort steht. Ohne Anmeldung ausführbar bleiben acht Funktionen: zwei brauchen Abläufe auf GitHub, sechs bewirken direkt aufgerufen nichts.
3. **Ein Test zu einem Verbot prüft den Grund der Ablehnung** (`reason` in `tests/support/refusal.ts`), nicht nur, dass irgendein Fehler kam.
