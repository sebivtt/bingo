# Gestaltung

Wie Pisten-Bingo aussieht (NFA-05, Issue #38). Vorlage ist die Vereinspräsentation „Saisonauftakt 2026/27“. Die Werte selbst (Farben, Schriften, Abstände, Größen von Logo, Bergkette und Kreisen) stehen nur in `src/index.css` (oberster Abschnitt); hier steht, wofür sie gedacht sind. Warum so: `docs/entscheidungen.md`, 2026-12-05 „Erscheinungsbild (#38)“.

## Farben

| Name im Code | Farbe | Wofür |
|---|---|---|
| `--violet` | Blauviolett `#616BF9` | Große Flächen: Startseite, Anmeldung, Kopfleiste, App-Symbol |
| `--violet-strong` | etwas dunkleres Blauviolett `#5560EE` | Hauptknöpfe, Links, Rahmen der Eingabefelder |
| `--navy` | Nachtblau `#1E2050` | Schrift auf hellem Grund; Hintergrund in dunkler Darstellung |
| `--sun` | Sonnengelb `#F4C95D` | Hervorhebungen (nummerierte Kreise, Code in der Mail), immer mit nachtblauer Schrift |
| `--lavender` | Lavendel `#C9CBF5` | Trennlinien, hintere Bergkette; Links in dunkler Darstellung |
| `--snow` | fast Weiß `#F5F6FF` | Grund der Arbeitsbildschirme in heller Darstellung |
| `--white` | Weiß | Karten (hell), Eingabefelder, Schrift auf Blauviolett |
| `--navy-card` | `#2C2F6B` | Karten in dunkler Darstellung |
| `--error-on-light`, `--error-on-dark` | Rot | Fehlermeldungen, „Abbrechen“; die dunklere Fassung füllt endgültige Knöpfe |
| `--green` | Grün `#15803D` | Knöpfe, die etwas übernehmen |
| `--gray-on-light`, `--gray-on-dark`, dazu `--gray-line-…` | Grau, mit etwas kräftigerem Rahmen | neutrale Knöpfe |
| `--record` | kräftiges Rot `#D92D20` | Nur der Aufnahmeknopf für Videos |

Die Bildschirme nutzen nicht diese Farben direkt, sondern Rollen (`--color-page`, `--color-card`, `--color-text`, `--color-link`, `--color-line`, `--color-error`, `--color-neutral`, `--color-neutral-line`). Die dunkle Darstellung tauscht nur die Rollen; sie folgt der Einstellung des iPhones.

Wo die Farbe nicht aus `src/index.css` kommen kann (`index.html`, `public/manifest.webmanifest`, `public/icon.svg`, Anmelde-Mail, Erinnerungsmails), steht derselbe Wert; Tests (`tests/unit/gestaltung.test.ts`, für die Erinnerungsmails `tests/unit/erinnerungsmails-regeln.test.ts`) melden Abweichungen.

## Bildschirme

- **Blauviolette Seiten:** Startseite ohne Anmeldung, Einladungsseite ohne Anmeldung, Code, Name, Meldungen beim Start. Oben Logo und „Pisten-Bingo“, darunter der Inhalt auf einer Karte, unten die Bergkette. Auch in dunkler Darstellung blauviolett; nur die Karte wird dunkel. Baustein: `BrandScreen` in `src/pages/Layout.tsx`.
- **Arbeitsbildschirme:** alles nach der Anmeldung. Blauvioletter Kopf mit „Pisten-Bingo“, darunter heller Grund (dunkel: Nachtblau) mit Karten. Baustein: `WorkScreen`. In „Meine Spiele“ ist jedes Spiel eine Karte zum Antippen, Titel in Anton; „Zurück“ steht schmal oben links, 44 Punkte hoch.
- **Startseite nach der Anmeldung (#134):** Oben links „Hallo …“, rechts daneben ein Knopf mit Personen-Zeichen, mindestens 44 × 44 Punkte zum Antippen, vorgelesen „Profil“; ein langer Name bricht um, das Zeichen bleibt stehen. Darunter der Reihe nach: Hinweis zum Home-Bildschirm und Meldungen, „Bitte bestätigen“, „Neu seit deinem letzten Besuch“, „Meine Spiele“ mit den Spielen, dann „Neues Spiel“ und „Spiel beitreten“ nebeneinander, zuletzt Impressum und Datenschutz.
- **Profil (#134):** eigene Seite mit „Zurück“ und der Überschrift „Profil“. Eine Karte „Dein Name“ mit dem Namen und dem Knopf „Name ändern“, darunter „Abmelden“. „Name ändern“ führt danach ins Profil zurück. Dazwischen steht auf iPhone und iPad im Browser „Auf den Home-Bildschirm“ mit den drei Schritten, auch nach „Verstanden“ (#135). Die Mail-Adresse steht nicht da.
- **Reiter im Spiel (#132):** Nach dem Start stehen unter Titel und Hinweis zum Home-Bildschirm „Brett“, „Rangliste“ und „Verlauf“ nebeneinander, und nur der gewählte Bereich ist zu sehen; beim Öffnen „Brett“. Schrift halbfett, der gewählte in Schriftfarbe mit kräftigem Strich darunter, die anderen in der Farbe der Links. Mindestens 44 Punkte hoch; die Schrift wächst nur bis zu einem Anteil der Bildschirmbreite mit, damit alle drei in eine Zeile passen. Die Bereiche haben keine eigene Überschrift, weil sie schon im Reiter steht. Verwaltet wird nur in den Einstellungen. Vor dem Start gibt es keine Reiter: „Mitspieler einladen“ (nur beim Ersteller), Brett und „Mitspieler“ (nur zum Lesen) stehen untereinander.
- **Einstellungen im Spiel (#133):** Oben auf der Spielseite steht rechts, auf einer Höhe mit „Zurück“, ein Knopf mit Zahnrad, mindestens 44 × 44 Punkte zum Antippen, vorgelesen „Einstellungen“. Es öffnet eine eigene Seite ohne Untermenüs, mit „Zurück“ und der Überschrift „Einstellungen“. Beim Ersteller von oben nach unten: „Mitspieler einladen“, „Mitspieler“ (mit „Entfernen“ und „Wieder zulassen“), „Spiel“, „Meine Mitteilungen“, „Als Vorlage kopieren“, zuletzt „Spiel beenden“ bzw. „Spiel löschen“. Bei Mitspielern: eine Karte mit „5×5 · läuft bis 12.03.“ und, wenn es so ist, „Jeder hat eine eigene Anordnung.“, dann „Meine Mitteilungen“, „Als Vorlage kopieren“, zuletzt „Austreten“. Was sich nicht mehr ändern lässt, steht als Text da („Größe: **5×5**“), nie als graues Feld. Der rote Knopf ganz unten hat mehr Abstand, damit man ihn nicht aus Versehen antippt. Reicht der Platz bei großer Schrift nicht, rutscht „Entfernen“ unter den Namen.
- **Brett (#33):** ohne Karte über die ganze Breite, jedes Feld ein weißes (dunkel: nachtblaues) Kästchen, das Freifeld Sonnengelb mit „Frei“. In der Ecke oben rechts kleine Zeichen für die Nachweise (Kamera, Filmkamera, Person mit Haken) in Schriftfarbe, in einer Zeile mit dem Haken und nie auf dem Text. Schrift und Zeichen wachsen mit der Textgröße des iPhones nur, solange das Feld Platz hat (#86); bis 5×5 stehen kurze Aufgaben auf dem eigenen Brett und beim Füllen so groß da, wie das Feld es erlaubt, höchstens wie der übrige Text und nie getrennt (#186); lange Aufgaben enden nach ganzen Zeilen mit „…“, Stichwörter stehen ganz da, lange in etwas kleinerer Schrift. Die ganze Aufgabe in voller Textgröße zeigt die Karte. Das Fenster eines Felds ist eine Karte über der abgedunkelten Seite. Nach dem Start (#6) sind erledigte Felder ebenfalls sonnengelb, mit einem Haken oben links; über dem Brett steht „8 von 25 erledigt“, und in der Rangliste sind die anderen Namen unterstrichen zum Antippen. Volle Reihen (#7) bekommen zusätzlich einen kräftigen blauvioletten Rahmen; schließt ein eigener Haken eine Reihe, steht drei Sekunden lang groß „Bingo!“ auf Sonnengelb über der Seite. Wartet ein Feld auf eine Bestätigung (#8), bleibt es weiß und trägt unten statt des Zeichens ein lavendelfarbenes Band „wartet“.
- **Spielregel (#186):** „Hak ab, was du geschafft hast. …“ steht auf der Einladung unter der Zeile zum Spiel und im laufenden Spiel über dem Zähler des eigenen Bretts, dort mit einem Satz zu den Zeichen, die auf dem Brett vorkommen. Mit dem ersten eigenen Feld, auch einem wartenden, verschwindet beides von selbst. Auf der Einladung steht unter „Beitreten“, wozu der Code da ist.
- **Karte eines Felds (#136):** Die Aufgabe steht als Überschrift in Anton, „Feld 7“ klein darunter, dann „Nachweis: …“; verlangt das Feld keinen, fehlt die Zeile. So auch für Mitspieler vor dem Start, auf fremden Brettern ohne die Zeile zum Nachweis; beim Freifeld ist „Freifeld“ die Überschrift. Bei großer Schrift wächst die Aufgabe nur bis zu einem Anteil der Bildschirmbreite mit, wird aber nie kleiner als der übrige Text; die Karte beginnt immer oben und lässt sich rollen. Vorgelesen wird erst die Aufgabe, dann die Feldnummer. Baustein: `CardTitle` in `src/pages/CardTitle.tsx`. Das Fenster zum Füllen und Korrigieren behält „Feld 7“ als Überschrift.
- **„Neues Spiel“ (#138):** zu sehen sind Titel, Größe mit kleiner Brettvorschau, Enddatum, die Zeile „Weitere Einstellungen“ und „Spiel anlegen“. Die Zeile klappt Freifeld, eigene Anordnung, Sichtbarkeit vor dem Start und „Nachweis für neue Felder“ auf; anfangs ist sie immer zu. Die Einstellungen eines bestehenden Spiels stehen weiter alle offen da.
- **Zeilen zum Aufklappen (#135):** neutraler Knopf, Text links, Pfeil rechts, mindestens 44 Punkte hoch; ein Tipp klappt auf und wieder zu, die Vorlesefunktion sagt den Zustand dazu. Bei großer Schrift brechen sie um. Baustein: `Fold` in `src/pages/Fold.tsx`. Mit beiden Zeilen und dem Gewinner passt ein 5×5-Brett, sobald die Spielregel weg ist (#186), auf 390 × 844 gerade ganz ins Bild, solange der Titel und „Tom hat das erste Bingo!“ in je eine Zeile passen; ein Test hält das fest.
- **Hinweis zum Home-Bildschirm (#73, #135):** eine Zeile zum Aufklappen direkt unter der Überschrift, im Spiel und auf der Startseite, in kleiner Schrift; aufgeklappt eine Karte mit den drei Schritten in gelben Kreisen und „Verstanden“. Im eingebauten Browser eines Messengers steht stattdessen auf der Karte der Einladungsseite und des Mail-Felds, unter dem Hauptknopf, der Hinweis auf Safari mit dem Knopf „Link kopieren“.
- **Ergebnis und Rangliste (#7):** Das Ergebnis steht als Karte oben im Reiter „Brett“, der Satz in Anton. Solange das Spiel läuft: „Tom hat das erste Bingo!“ in etwas kleinerer Schrift, damit auch längere Vornamen in eine Zeile passen, darunter klein „Das Spiel läuft weiter.“ (#136); nach dem Ende „Tom hat gewonnen!“, ohne ein einziges erledigtes Feld „Kein Bingo – niemand hat ein Feld erledigt.“ (#186). In der Rangliste ist die eigene Zeile sonnengelb, die anderen Namen sind unterstrichen zum Antippen. Reicht der Platz bei großer Schrift nicht, steht der Name unter dem Platz (#85).
- **„Bitte bestätigen“ und „Neu seit deinem letzten Besuch“ (#8):** auf der Startseite über „Meine Spiele“; ohne Inhalt fehlt der Abschnitt ganz. Im Spiel stehen die Anfragen über dem Brett als eine Zeile zum Aufklappen, „2 Anfragen warten auf dich“ (#135); wer über eine Mitteilung kommt, sieht sie aufgeklappt. Jede Anfrage ist eine Karte mit dem Satz „Anna sagt: ‚Als Erster am Lift‘ geschafft. Stimmt das?“, darunter etwas kleiner der Titel des Spiels (nur auf der Startseite) und für Zeugen „Du warst dabei“ (#136), mit „Bestätigen“ und „Ablehnen“ nebeneinander, bei großer Schrift untereinander; der Grund klappt in derselben Karte auf. Neue Bingos stehen als Zeilen in einer gemeinsamen Karte.
- **Foto und Verlauf (#9):** Die Karte eines Foto-Felds zeigt das Foto ganz, höchstens knapp halb so hoch wie der Bildschirm, damit die Knöpfe darunter erreichbar bleiben. Der Verlauf steht im eigenen Reiter in einer Karte, Einträge durch eine Linie getrennt. Fotos und Videos stehen darin als Quadrat von 72 × 72 Punkten rechts neben dem Text, mittig zugeschnitten; der Platz ist schon beim Laden frei gehalten (#137). Bleibt dem Text daneben zu wenig Platz, also bei großer Schrift und bei 320 Punkten Breite, steht das Bild darunter. „Ohne Netz nicht verfügbar“ und die anderen Sätze statt eines Bilds stehen unter dem Text, über die ganze Breite. Bildschirmfüllend steht das Foto immer auf Nachtblau.
- **Video (#10):** wie Fotos, dazu unten links auf dem Vorschaubild „▶ 0:20“, im Verlauf in kleinerer Schrift, die nur wenig mitwächst. Gibt es schon ein Video, stehen „Video aufnehmen“ und „Aus Mediathek wählen“ erst nach „Video ersetzen“ da. Aufnehmen, Ansehen und Abspielen füllen den ganzen Bildschirm in Dunkelblau. Der Aufnahmeknopf ist kräftig rot: rund zum Starten, eckig zum Stoppen. Die Frontkamera zeigt sich gespiegelt, gespeichert wird ungespiegelt.
- **Laden (#83):** Wo noch etwas lädt, steht eine leere Karte, nach 1 Sekunde mit „Lädt …“, nach 15 Sekunden mit „Keine Verbindung …“ und „Nochmal versuchen“. Blauviolette Seiten bleiben die erste Sekunde ganz leer. Nach dem Antippen steht sofort „Lädt …“ da, und der Knopf bleibt ausgegraut stehen, damit nichts unter den Finger rückt; ein Brett bleibt dabei zu sehen. Baustein: `src/pages/Loading.tsx`.
- **Zu alter Browser (#72):** blauviolette Seite mit „Pisten-Bingo“ und einem Satz auf weißer Karte, ohne Logo und Anton. Steht mit festen Farben in `index.html`, weil dort auch das Aussehen der App fehlen kann.
- **Ohne Netz (#40):** Der Hinweis „Ohne Netz · Stand von …“ ist ein nachtblauer Streifen mit weißer Schrift direkt unter dem Kopf (in dunkler Darstellung in der Farbe der Karten), auf blauvioletten Seiten eine nachtblaue Karte ganz oben; mit Netz nimmt er keinen Platz ein. Statt eines Fotos oder Videos steht auf derselben grauen Fläche wie beim Laden „Ohne Netz nicht verfügbar“.
- **Warteschlange (#41):** „3 Einträge warten auf Netz“, „Wird gesendet … 2 von 3“ und „Alles gesendet.“ stehen im selben nachtblauen Streifen, unter „Ohne Netz · Stand von …“. Ein wartendes Feld sieht aus wie ein erledigtes; statt der Zeichen für die Nachweise trägt es oben rechts eine kleine Wolke. Wartet eine Anfrage, bleibt es weiß, mit Wolke und „wartet“. Was nicht angenommen wurde, steht als Karte ganz oben auf jedem Arbeitsbildschirm, bis man es mit „In Fotos sichern“, „Verwerfen“ oder „Verstanden“ erledigt.
- **Sichern (#42):** Am bildschirmfüllenden Foto oder Video steht unten „Sichern“, darunter „Schließen“; Stand und Meldung stehen darüber, auf dem Nachtblau immer in Weiß bzw. hellem Rot. „Meine Fotos und Videos sichern“ steht oben im Verlauf; aufgeklappt folgen Anzahl und je Paket ein Knopf.
- **Löschen nach 30 Tagen (#43):** „Fotos und Videos sind noch bis … da. …“ steht im beendeten Spiel als eigene Karte unter dem Ergebnis, in „Meine Spiele“ als zweite Zeile beim Spiel. Danach steht in Verlauf und Karte nur ein Satz statt des Bilds, ohne graue Fläche.
- **Als Vorlage kopieren (#13):** Knopf in den Einstellungen, über dem roten Knopf ganz unten. In der Kopie steht der Hinweis „Kopie angelegt. …“ als eigene Karte direkt unter dem Titel.
- **Meine Mitteilungen (#117):** eigener Abschnitt mit Karte in den Einstellungen (#133), bei jedem Mitspieler, bis zum Ende der Nachfrist. Oben „Gilt nur für dich.“, dann der Knopf „Mitteilungen einschalten“ oder ein Satz zum Zustand des Geräts, darunter die Schalter „Bestätigungsanfragen“, „Bingos“ und „Spielstart“ (#118).
- **Frage nach Mitteilungen (#118):** Karte ganz oben auf der Startseite, an der Stelle des Hinweises zum Home-Bildschirm; beide stehen nie gleichzeitig da. Die Frage in normaler Schrift, darunter „Einschalten“ und „Später“ nebeneinander wie bei „Bitte bestätigen“.

## Knöpfe

Jeder Knopf hat eine Fläche oder einen Rahmen; die Farbe sagt, was er tut (#112). Die Klassen stehen in `src/index.css`. Ein Test ordnet jeden Knopf ein (`tests/support/buttons.ts`); ein neuer gehört dort dazu.

| Art | Aussehen | Klasse | Wofür |
|---|---|---|---|
| Übernehmen | grün gefüllt | `confirm` | speichert, bestätigt oder legt an: „Speichern“, „Erledigt“, „Bestätigen“, „Verwenden“, „Spiel anlegen“, „Kopieren“ in der Rückfrage |
| Weg hier | roter Rahmen, rote Schrift | `cancel` | nur „Abbrechen“ |
| Endgültig | rot gefüllt | `danger` | danach ist etwas weg oder vorbei: „Austreten“, „Spiel beenden“, „Spiel löschen“, „Feld leeren“, „Verwerfen“, und in Rückfragen der Knopf, der es tut |
| Hauptknopf | blauviolett gefüllt | keine | der wichtigste nächste Schritt, z. B. „Spiel starten“, „Beitreten“, „Sichern“ |
| Neutral | graue Fläche mit Rahmen | `neutral` | alles Übrige, auch „Zurück“, „Schließen“, Zahnrad, Profil und Zeilen zum Aufklappen |

- Ein Knopf, der erst eine Rückfrage öffnet (z. B. „Foto entfernen“), ist neutral; rot ist der in der Rückfrage. Ausnahme sind die oben genannten roten.
- **Antippen:** Sofort erscheint ein Ring, der Knopf wird etwas dunkler und gibt kurz nach. Mit „Bewegung reduzieren“ bleibt er stehen, Ring und Farbe kommen trotzdem. Gesperrte Knöpfe sind blass und reagieren nicht.
- **Größe (#87):** Alles zum Antippen ist auch bei kleinster Textgröße mindestens 44 Punkte hoch (`--tap-height`), und keine Fläche liegt auf einer anderen. Das gilt auch für Schalterzeilen, die Namen in der Rangliste und die Links der Fußzeile; deren Fläche ragt unsichtbar über die Schrift hinaus. Ausgenommen sind nur die Felder des Bretts. Ein Test misst es auf allen Seiten (`tests/support/tap-targets.ts`).
- Keine Knöpfe in diesem Sinn: Links, unterstrichene Namen, Reiter, Felder des Bretts, Spielkarten, Fotos und Videos zum Antippen, der Aufnahmeknopf.

## Schriften

- Überschriften und der Name „Pisten-Bingo“: **Anton**, mit der App ausgeliefert (Paket `@fontsource/anton`, Lizenz OFL), nie von einem fremden Server. Bis sie geladen ist, steht die Systemschrift.
- Übriger Text: die Systemschrift des Geräts.
- Überschriften auf Karten (z. B. die Frage nach dem Namen) ebenfalls in Anton.
- Schriftgrößen in `rem`: Auf dem iPhone folgt die Grundschrift der Einstellung „Textgröße“. Seitliche Abstände und die beiden großen Titel wachsen nur bis zu einem Anteil der Bildschirmbreite mit (`--gutter`, `--size-brand-title`, `--size-page-title`), damit bei großer Schrift auch auf dem iPhone SE Platz für den Inhalt bleibt. Ausnahme sind die Felder des Bretts (Abschnitt „Bildschirme“, „Brett“). Lange Wörter werden getrennt.

## Formen

- Karten mit runden Ecken; Knöpfe und Felder mit kleineren Rundungen.
- Nummerierte Kreise in Sonnengelb für Schritte (z. B. Anmeldung 1–3); ebenso das Freifeld in der kleinen Brettvorschau. Die Vorschau ist nie breiter als ihre Karte; reicht der Platz bei großer Schrift nicht, steht „Nötig sind … Aufgaben.“ darunter (#84).
- Kleine, gesperrte Großbuchstaben über Abschnitten, für die Vorlesefunktion eine Überschrift (Baustein `SectionTitle`). Schritte wie „1 Anmelden“ sehen gleich aus, sind aber nur Text (Baustein `Eyebrow`, #87).
- Kein Fenster und keine Karte liegt unter Uhrzeit oder Aussparung; die Ränder des iPhones stehen in `--safe-top` und den drei anderen (#87).
- Bergkette nur als unterer Abschluss blauvioletter Seiten, nie hinter Text.

## Vorlesen (#87)

- Nach dem Schließen des Fensters eines Felds steht der Fokus wieder auf diesem Feld; gibt es das nicht mehr, auf dem Brett. Baut sich die Spielseite nach Start oder Ende neu auf, steht er auf ihrer Überschrift.
- Auch wo ein Feld nur das Stichwort zeigt, hört man die ganze Aufgabe: „Feld 1: Mit der Gondel fahren. Nachweis: Foto“.

## Lesbarkeit

- Jeder Text erfüllt WCAG AA (Kontrast 4,5 : 1, große Schrift 3 : 1), hell und dunkel. Ein Test prüft alle Seiten (`tests/e2e/gestaltung.spec.ts`, V1).
- Weiß auf Blauviolett erreicht nur 4,2 : 1, also nur in großer Schrift (ab 24 px, fett ab 18,66 px). Kleinerer Text auf blauvioletten Seiten steht deshalb auf der Karte; Knöpfe nutzen das dunklere `--violet-strong` (4,9 : 1).
- Auf Gelb immer Nachtblau. Links nie auf Lavendel (nur 3,1 : 1).

## Logo

Das Logo des Vereins ist genau eine Datei: `public/logo.svg`, weiß, weil es auf Blauviolett steht. Bis die echte Datei da ist, steht dort ein nachgezeichneter Platzhalter. Zum Austausch nur diese Datei ersetzen (als SVG mit demselben Namen). Kommt das Logo nur als PNG, braucht es zusätzlich eine Zeile in `src/pages/Layout.tsx`.

Das App-Symbol (`public/icon.svg`, weißer Berg auf Blauviolett) bleibt auch nach dem Austausch. Nach jeder Änderung daran: `npm run icons`.
