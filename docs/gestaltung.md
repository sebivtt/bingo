# Gestaltung

Wie Pisten-Bingo aussieht (NFA-05, Issue #38). Vorlage ist die Vereinspräsentation „Saisonauftakt 2026/27“. Die Werte selbst (Farben, Schriften, Abstände, Größen von Logo, Bergkette und Kreisen) stehen nur in `src/index.css` (oberster Abschnitt); hier steht, wofür sie gedacht sind. Warum so: `docs/entscheidungen.md`, 2026-12-05 „Erscheinungsbild (#38)“.

## Farben

| Name im Code | Farbe | Wofür |
|---|---|---|
| `--violet` | Blauviolett `#616BF9` | Große Flächen: Startseite, Anmeldung, Kopfleiste, App-Symbol |
| `--violet-strong` | etwas dunkleres Blauviolett `#5560EE` | Knöpfe, Links, Rahmen der Eingabefelder |
| `--navy` | Nachtblau `#1E2050` | Schrift auf hellem Grund; Hintergrund in dunkler Darstellung |
| `--sun` | Sonnengelb `#F4C95D` | Hervorhebungen (nummerierte Kreise, Code in der Mail), immer mit nachtblauer Schrift |
| `--lavender` | Lavendel `#C9CBF5` | Trennlinien, hintere Bergkette; Links in dunkler Darstellung |
| `--snow` | fast Weiß `#F5F6FF` | Grund der Arbeitsbildschirme in heller Darstellung |
| `--white` | Weiß | Karten (hell), Eingabefelder, Schrift auf Blauviolett |
| `--navy-card` | `#2C2F6B` | Karten in dunkler Darstellung |
| `--error-on-light`, `--error-on-dark` | Rot | Fehlermeldungen |
| `--record` | kräftiges Rot `#D92D20` | Nur der Aufnahmeknopf für Videos |

Die Bildschirme nutzen nicht diese Farben direkt, sondern Rollen (`--color-page`, `--color-card`, `--color-text`, `--color-link`, `--color-line`, `--color-error`). Die dunkle Darstellung tauscht nur die Rollen; sie folgt der Einstellung des iPhones.

Wo die Farbe nicht aus `src/index.css` kommen kann (`index.html`, `public/manifest.webmanifest`, `public/icon.svg`, Anmelde-Mail, Erinnerungsmails), steht derselbe Wert; Tests (`tests/unit/gestaltung.test.ts`, für die Erinnerungsmails `tests/unit/erinnerungsmails-regeln.test.ts`) melden Abweichungen.

## Bildschirme

- **Blauviolette Seiten:** Startseite ohne Anmeldung, Code, Name, Meldungen beim Start. Oben Logo und „Pisten-Bingo“, darunter der Inhalt auf einer Karte, unten die Bergkette. Auch in dunkler Darstellung blauviolett; nur die Karte wird dunkel. Baustein: `BrandScreen` in `src/pages/Layout.tsx`.
- **Arbeitsbildschirme:** alles nach der Anmeldung. Blauvioletter Kopf mit „Pisten-Bingo“, darunter heller Grund (dunkel: Nachtblau) mit Karten. Baustein: `WorkScreen`. In „Meine Spiele“ ist jedes Spiel eine Karte zum Antippen, Titel in Anton; „Zurück“ steht klein oben links.
- **Startseite nach der Anmeldung (#134):** Oben links „Hallo …“, rechts daneben ein Personen-Zeichen in der Farbe der Links, mindestens 44 × 44 Punkte zum Antippen, vorgelesen „Profil“; ein langer Name bricht um, das Zeichen bleibt stehen. Darunter der Reihe nach: Hinweis zum Home-Bildschirm und Meldungen, „Bitte bestätigen“, „Neu seit deinem letzten Besuch“, „Meine Spiele“ mit den Spielen, dann „Neues Spiel“ (gefüllt) und „Spiel beitreten“ (umrandet) nebeneinander, zuletzt Impressum und Datenschutz.
- **Profil (#134):** eigene Seite mit „Zurück“ und der Überschrift „Profil“. Eine Karte „Dein Name“ mit dem Namen und dem umrandeten Knopf „Name ändern“, darunter „Abmelden“, ebenfalls umrandet. „Name ändern“ führt danach ins Profil zurück. Dazwischen steht auf iPhone und iPad im Browser „Auf den Home-Bildschirm“ mit den drei Schritten, auch nach „Verstanden“ (#135). Die Mail-Adresse steht nicht da.
- **Reiter im Spiel (#132):** Nach dem Start stehen unter Titel und Hinweis zum Home-Bildschirm „Brett“, „Rangliste“ und „Verlauf“ nebeneinander, und nur der gewählte Bereich ist zu sehen; beim Öffnen „Brett“. Schrift halbfett, der gewählte in Schriftfarbe mit kräftigem Strich darunter, die anderen in der Farbe der Links. Mindestens 44 Punkte hoch; die Schrift wächst nur bis zu einem Anteil der Bildschirmbreite mit, damit alle drei in eine Zeile passen. Die Bereiche haben keine eigene Überschrift, weil sie schon im Reiter steht. Verwaltet wird nur in den Einstellungen. Vor dem Start gibt es keine Reiter: „Mitspieler einladen“ (nur beim Ersteller), Brett und „Mitspieler“ (nur zum Lesen) stehen untereinander.
- **Einstellungen im Spiel (#133):** Oben auf der Spielseite steht rechts, auf einer Höhe mit „Zurück“, ein Zahnrad in der Farbe der Links, mindestens 44 × 44 Punkte zum Antippen, vorgelesen „Einstellungen“. Es öffnet eine eigene Seite ohne Untermenüs, mit „Zurück“ und der Überschrift „Einstellungen“. Beim Ersteller von oben nach unten: „Mitspieler einladen“, „Mitspieler“ (mit „Entfernen“ und „Wieder zulassen“), „Spiel“, „Meine Mitteilungen“, „Als Vorlage kopieren“, zuletzt „Spiel beenden“ bzw. „Spiel löschen“. Bei Mitspielern: eine Karte mit „5×5 · läuft bis 12.03.“ und, wenn es so ist, „Jeder hat eine eigene Anordnung.“, dann „Meine Mitteilungen“, „Als Vorlage kopieren“, zuletzt „Austreten“. Was sich nicht mehr ändern lässt, steht als Text da („Größe: **5×5**“), nie als graues Feld. Der rote Knopf ganz unten hat mehr Abstand, damit man ihn nicht aus Versehen antippt. Reicht der Platz bei großer Schrift nicht, rutscht „Entfernen“ unter den Namen.
- **Brett (#33):** ohne Karte über die ganze Breite, jedes Feld ein weißes (dunkel: nachtblaues) Kästchen, das Freifeld Sonnengelb mit „Frei“. In der Ecke oben rechts kleine Zeichen für die Nachweise (Kamera, Filmkamera, Person mit Haken) in Schriftfarbe, in einer Zeile mit dem Haken und nie auf dem Text. Schrift und Zeichen wachsen mit der Textgröße des iPhones nur, solange das Feld Platz hat (#86); lange Aufgaben enden nach ganzen Zeilen mit „…“, Stichwörter stehen ganz da, lange in etwas kleinerer Schrift. Die ganze Aufgabe in voller Textgröße zeigt die Karte. Das Fenster eines Felds ist eine Karte über der abgedunkelten Seite. Nach dem Start (#6) sind erledigte Felder ebenfalls sonnengelb, mit einem Haken oben links; über dem Brett steht „8 von 25 erledigt“, und in der Rangliste sind die anderen Namen unterstrichen zum Antippen. Volle Reihen (#7) bekommen zusätzlich einen kräftigen blauvioletten Rahmen; schließt ein eigener Haken eine Reihe, steht drei Sekunden lang groß „Bingo!“ auf Sonnengelb über der Seite. Wartet ein Feld auf eine Bestätigung (#8), bleibt es weiß und trägt unten statt des Zeichens ein lavendelfarbenes Band „wartet“.
- **Karte eines Felds (#136):** Die Aufgabe steht als Überschrift in Anton, „Feld 7“ klein darunter, dann „Nachweis: …“; verlangt das Feld keinen, fehlt die Zeile. So auch für Mitspieler vor dem Start, auf fremden Brettern ohne die Zeile zum Nachweis; beim Freifeld ist „Freifeld“ die Überschrift. Bei großer Schrift wächst die Aufgabe nur bis zu einem Anteil der Bildschirmbreite mit, wird aber nie kleiner als der übrige Text; die Karte beginnt immer oben und lässt sich rollen. Vorgelesen wird erst die Aufgabe, dann die Feldnummer. Baustein: `CardTitle` in `src/pages/CardTitle.tsx`. Das Fenster zum Füllen und Korrigieren behält „Feld 7“ als Überschrift.
- **Zeilen zum Aufklappen (#135):** Text links, Pfeil rechts, mindestens 44 Punkte hoch; ein Tipp klappt auf und wieder zu, die Vorlesefunktion sagt den Zustand dazu. Bei großer Schrift brechen sie um. Baustein: `Fold` in `src/pages/Fold.tsx`. Mit beiden Zeilen und dem Gewinner passt ein 5×5-Brett auf 390 × 844 gerade ganz ins Bild, solange der Titel und „Tom hat das erste Bingo!“ in je eine Zeile passen; ein Test hält das fest.
- **Hinweis zum Home-Bildschirm (#73, #135):** eine Zeile zum Aufklappen direkt unter der Überschrift, im Spiel und auf der Startseite, klein und in der Farbe der Links; aufgeklappt eine Karte mit den drei Schritten in gelben Kreisen und „Verstanden“. Im eingebauten Browser eines Messengers steht stattdessen auf der Karte der Einladungsseite und des Mail-Felds, unter dem Hauptknopf, der Hinweis auf Safari mit umrandetem Knopf „Link kopieren“.
- **Ergebnis und Rangliste (#7):** Das Ergebnis steht als Karte oben im Reiter „Brett“, der Satz in Anton. Solange das Spiel läuft: „Tom hat das erste Bingo!“ in etwas kleinerer Schrift, damit auch längere Vornamen in eine Zeile passen, darunter klein „Das Spiel läuft weiter.“ (#136); nach dem Ende „Tom hat gewonnen!“. In der Rangliste ist die eigene Zeile sonnengelb, die anderen Namen sind unterstrichen zum Antippen.
- **„Bitte bestätigen“ und „Neu seit deinem letzten Besuch“ (#8):** auf der Startseite über „Meine Spiele“; ohne Inhalt fehlt der Abschnitt ganz. Im Spiel stehen die Anfragen über dem Brett als eine Zeile zum Aufklappen auf einer flachen Karte, „2 Anfragen warten auf dich“ (#135); wer über eine Mitteilung kommt, sieht sie aufgeklappt. Jede Anfrage ist eine Karte mit dem Satz „Anna sagt: ‚Als Erster am Lift‘ geschafft. Stimmt das?“, darunter etwas kleiner der Titel des Spiels (nur auf der Startseite) und für Zeugen „Du warst dabei“ (#136), mit „Bestätigen“ (gefüllt) und „Ablehnen“ (umrandet) nebeneinander, bei großer Schrift untereinander; der Grund klappt in derselben Karte auf. Neue Bingos stehen als Zeilen in einer gemeinsamen Karte.
- **Foto und Verlauf (#9):** Die Karte eines Foto-Felds zeigt das Foto ganz, höchstens knapp halb so hoch wie der Bildschirm, damit die Knöpfe darunter erreichbar bleiben. „Foto hinzufügen“ ist gefüllt, „Foto ersetzen“, „Doch nicht erledigt“ und „Foto entfernen“ sind umrandet. Der Verlauf steht im eigenen Reiter in einer Karte, Einträge durch eine Linie getrennt, Fotos darin als Ausschnitt in fester Höhe, damit beim Laden nichts springt. Bildschirmfüllend steht das Foto immer auf Nachtblau.
- **Video (#10):** wie Fotos, dazu unten links auf dem Vorschaubild „▶ 0:20“. „Video aufnehmen“ ist gefüllt, „Aus Mediathek wählen“ umrandet; gibt es schon ein Video, stehen beide erst nach „Video ersetzen“ da. Aufnehmen, Ansehen und Abspielen füllen den ganzen Bildschirm in Dunkelblau. Der Aufnahmeknopf ist als einziger rot: rund zum Starten, eckig zum Stoppen. Die Frontkamera zeigt sich gespiegelt, gespeichert wird ungespiegelt.
- **Ohne Netz (#40):** Der Hinweis „Ohne Netz · Stand von …“ ist ein nachtblauer Streifen mit weißer Schrift direkt unter dem Kopf (in dunkler Darstellung in der Farbe der Karten), auf blauvioletten Seiten eine nachtblaue Karte ganz oben; mit Netz nimmt er keinen Platz ein. Statt eines Fotos oder Videos steht auf derselben grauen Fläche wie beim Laden „Ohne Netz nicht verfügbar“.
- **Warteschlange (#41):** „3 Einträge warten auf Netz“, „Wird gesendet … 2 von 3“ und „Alles gesendet.“ stehen im selben nachtblauen Streifen, unter „Ohne Netz · Stand von …“. Ein wartendes Feld sieht aus wie ein erledigtes; statt der Zeichen für die Nachweise trägt es oben rechts eine kleine Wolke. Wartet eine Anfrage, bleibt es weiß, mit Wolke und „wartet“. Auf der Karte sind „Foto ersetzen“ und „Nicht senden“ umrandet. Was nicht angenommen wurde, steht als Karte ganz oben auf jedem Arbeitsbildschirm, bis man es erledigt: „In Fotos sichern“ gefüllt, „Verwerfen“ und „Verstanden“ umrandet.
- **Sichern (#42):** Am bildschirmfüllenden Foto oder Video steht unten „Sichern“ (gefüllt), darunter „Schließen“ als Text; Stand und Meldung stehen darüber, auf dem Nachtblau immer in Weiß bzw. hellem Rot. „Meine Fotos und Videos sichern“ ist umrandet und steht oben im Verlauf; aufgeklappt folgen Anzahl und je Paket ein gefüllter Knopf.
- **Löschen nach 30 Tagen (#43):** „Fotos und Videos sind noch bis … da. …“ steht im beendeten Spiel als eigene Karte unter dem Ergebnis, in „Meine Spiele“ als zweite Zeile beim Spiel. Danach steht in Verlauf und Karte nur ein Satz statt des Bilds, ohne graue Fläche.
- **Als Vorlage kopieren (#13):** umrandeter Knopf in den Einstellungen, über dem roten Knopf ganz unten. In der Kopie steht der Hinweis „Kopie angelegt. …“ als eigene Karte direkt unter dem Titel.
- **Meine Mitteilungen (#117):** eigener Abschnitt mit Karte in den Einstellungen (#133), bei jedem Mitspieler, bis zum Ende der Nachfrist. Oben „Gilt nur für dich.“, dann der gefüllte Knopf „Mitteilungen einschalten“ oder ein Satz zum Zustand des Geräts, darunter die Schalter „Bestätigungsanfragen“, „Bingos“ und „Spielstart“ (#118).
- **Frage nach Mitteilungen (#118):** Karte ganz oben auf der Startseite, an der Stelle des Hinweises zum Home-Bildschirm; beide stehen nie gleichzeitig da. Die Frage in normaler Schrift, darunter „Einschalten“ (gefüllt) und „Später“ (umrandet) nebeneinander wie bei „Bitte bestätigen“.

## Schriften

- Überschriften und der Name „Pisten-Bingo“: **Anton**, mit der App ausgeliefert (Paket `@fontsource/anton`, Lizenz OFL), nie von einem fremden Server. Bis sie geladen ist, steht die Systemschrift.
- Übriger Text: die Systemschrift des Geräts.
- Überschriften auf Karten (z. B. die Frage nach dem Namen) ebenfalls in Anton.
- Schriftgrößen in `rem`: Auf dem iPhone folgt die Grundschrift der Einstellung „Textgröße“. Seitliche Abstände und die beiden großen Titel wachsen nur bis zu einem Anteil der Bildschirmbreite mit (`--gutter`, `--size-brand-title`, `--size-page-title`), damit bei großer Schrift auch auf dem iPhone SE Platz für den Inhalt bleibt. Ausnahme sind die Felder des Bretts (Abschnitt „Bildschirme“, „Brett“). Lange Wörter werden getrennt.

## Formen

- Karten mit runden Ecken; Knöpfe und Felder mit kleineren Rundungen.
- Nummerierte Kreise in Sonnengelb für Schritte (z. B. Anmeldung 1–3); ebenso das Freifeld in der kleinen Brettvorschau.
- Kleine, gesperrte Großbuchstaben über Abschnitten (Baustein `Eyebrow`).
- Bergkette nur als unterer Abschluss blauvioletter Seiten, nie hinter Text.

## Lesbarkeit

- Jeder Text erfüllt WCAG AA (Kontrast 4,5 : 1, große Schrift 3 : 1), hell und dunkel. Ein Test prüft alle Seiten (`tests/e2e/gestaltung.spec.ts`, V1).
- Weiß auf Blauviolett erreicht nur 4,2 : 1, also nur in großer Schrift (ab 24 px, fett ab 18,66 px). Kleinerer Text auf blauvioletten Seiten steht deshalb auf der Karte; Knöpfe nutzen das dunklere `--violet-strong` (4,9 : 1).
- Auf Gelb immer Nachtblau. Links nie auf Lavendel (nur 3,1 : 1).

## Logo

Das Logo des Vereins ist genau eine Datei: `public/logo.svg`, weiß, weil es auf Blauviolett steht. Bis die echte Datei da ist, steht dort ein nachgezeichneter Platzhalter. Zum Austausch nur diese Datei ersetzen (als SVG mit demselben Namen). Kommt das Logo nur als PNG, braucht es zusätzlich eine Zeile in `src/pages/Layout.tsx`.

Das App-Symbol (`public/icon.svg`, weißer Berg auf Blauviolett) bleibt auch nach dem Austausch. Nach jeder Änderung daran: `npm run icons`.
