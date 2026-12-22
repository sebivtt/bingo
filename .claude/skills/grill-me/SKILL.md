---
name: grill-me
description: Ein GitHub-Issue vor der Umsetzung vollständig klären, indem die KI jede offene Frage selbst entscheidet und Sebastian nur zu wesentlichen Entscheidungen fragt, dann das Issue überarbeiten, bei Bedarf aufteilen und das Label „geklärt“ setzen. Verwenden, bevor ein Issue ohne Label „geklärt“ umgesetzt wird, und wenn Sebastian „grill me“, „frag mich aus“ oder „Issue klären“ sagt.
---

# Grill-Me: ein Issue vor der Umsetzung klären

Umgesetzt wird nur, was vollständig geklärt ist. Dieser Ablauf geht alle Themen durch, bis zu einem Issue keine Fragen mehr offen sind, und hält alle Antworten im Issue fest. Was wesentlich ist, entscheidet Sebastian, alles andere die KI (`CLAUDE.md`, „Zusammenarbeit mit Sebastian“). Sagt Sebastian selbst „grill me“ oder „frag mich aus“, bekommt er alle fachlichen Fragen. Gesprochen wird nach `CLAUDE.md`, „Zusammenarbeit mit Sebastian“. Fachlich ist alles, was regelt, wer was darf, wie etwas aussieht und was im Grenzfall passiert.

**Kurzform:** Für Issues mit höchstens einem neuen Punkt oder ohne fachliches Verhalten genügt die Kurzform: nur das Issue und die betroffenen Dateien lesen, nur die zutreffenden Themen.

## 1. Vorbereiten, ohne zu fragen

Sebastian wird nie etwas gefragt, was im Code oder in der Doku steht.

- Das Issue samt Kommentaren; gibt es ein Protokoll einer unterbrochenen Runde, dort weitermachen.
  ```bash
  gh api repos/sebivtt/bingo/issues/<nummer> --jq '.title, .body'
  gh api repos/sebivtt/bingo/issues/<nummer>/comments --paginate --jq '.[].body'
  ```
- Alle offenen Issues und die eingetragenen Abhängigkeiten:
  ```bash
  gh api --paginate "repos/sebivtt/bingo/issues?state=open&per_page=100" \
    --jq '.[] | select(.pull_request == null) | "#\(.number) \(.title)"'
  gh api repos/sebivtt/bingo/issues/<nummer>/dependencies/blocked_by --jq '.[] | "#\(.number) \(.state)"'
  ```
- In `docs/anforderungen.md` die betroffenen IDs und das Glossar; in `docs/entscheidungen.md` die Einträge zum Thema (`grep -n -E '#<nummer>\b|<ID>|<Stichwort>' docs/entscheidungen.md`). Nicht die ganzen Dateien.
- Den betroffenen Code, gezielt.

## 2. Themen durchgehen

Je offener Frage festhalten, ob sie wesentlich ist. Diese Themen durchgehen, nur Unzutreffendes auslassen:
- **Ziel:** Welches Problem, für wen? Woran merkt man, dass es erfüllt ist?
- **Fachliches Verhalten:** Ändert sich für Spielende etwas? Wenn nicht, festhalten („Szenarien: keine.“ mit Grund).
- **Rechte:** Wer darf es sehen, wer ändern, wer ausdrücklich nicht (Ersteller, Mitspieler, Fremde ohne Einladung)? Bringt das Issue neue Daten, wird hier festgelegt, wer sie sehen, anlegen, ändern und löschen darf.
- **Ablauf:** Wo in der App, was passiert vorher und danach?
- **Grenzfälle:** ohne Netz, Spiel beendet, Mitspieler entfernt, zwei gleichzeitig, leere Eingaben, sehr große Dateien.
- **Meldungen:** Was sieht man bei Fehler und Erfolg, mit welchem Wortlaut?
- **Aussehen und Bedienung** auf dem iPhone.
- **Vorschau:** Ändert das Issue, was man sieht oder bedient, gehört sie dazu (`CLAUDE.md`, Ablauf je Aufgabe Nr. 5); ein Verzicht kommt als Zeile „Vorschau: keine.“ mit Grund ins Issue.
- **Abhängigkeiten** zu offenen Issues.
- **Umsetzungsmöglichkeiten** mit spürbaren Folgen (Kosten, Aufwand, Risiko), jeweils mit Empfehlung.
- **Abgrenzung:** Was gehört ausdrücklich nicht dazu? Was wird auf später verschoben?
- **Prüfbarkeit:** Ist jedes Akzeptanzkriterium durch Ausprobieren prüfbar?

## 3. Wesentliches einzeln fragen

Gibt es keine wesentliche Frage, entfällt dieser Abschnitt. Sonst vor der ersten Frage in zwei, drei Sätzen sagen, worum es geht und wie viele Fragen es werden.

- **Genau eine Frage pro Nachricht**, mit dem Auswahl-Werkzeug (`AskUserQuestion`), wenn vorhanden.
- Jede Frage hat ein, zwei Sätze Hintergrund, die Frage, die Möglichkeiten mit Folgen und eine **Empfehlung** mit Begründung.
- Den Stand mitzählen („Frage 4 von etwa 9“); ändert sich die Zahl, kurz sagen.
- Ist eine Antwort unklar oder widerspricht einer früheren: nachfragen statt deuten.
- Bei „Pause“ oder „stop“ sofort anhalten und den Stand als Kommentar ins Issue schreiben (beantwortete Fragen mit Antwort, offene Fragen).

## 4. Entscheidungen zusammenstellen

Alle Entscheidungen als kurze Liste, getrennt nach „von Sebastian entschieden“ (in seinen Worten) und „von der KI entschieden“ (mit Grund). Sie kommt ins Protokoll (Abschnitt 6).

## 5. Szenarien

- Die KI schreibt Szenarien: wer tut was, was passiert; gruppiert nach erlaubt, verboten und Grenzfälle; mit erfundenen Personen (Anna, Ben, Carla …).
- Enthält ein Szenario eine wesentliche Entscheidung, die noch offen ist, zurück zu Abschnitt 3.
- Dazu der Abschnitt **„Was bleibt unverändert?“**: welche bestehenden Abläufe dieselben Daten berühren und gleich bleiben müssen.
- Danach als Kommentar „Szenarien (Datum)“ ins Issue, mit der Angabe, was davon Sebastian entschieden hat.

## 6. Issue überarbeiten

- Den Text des Issues so neu schreiben, dass er ohne das Gespräch vollständig ist, mit den Überschriften der Vorlage (`.github/ISSUE_TEMPLATE/`). Unter „Offene Fragen“ steht danach „Keine, geklärt am <Datum>“.
- Abhängigkeiten auf GitHub eintragen (Skill `issue-anlegen`, Abschnitt 4).
- Auf später Verschobenes als eigenes Issue mit Label `vorgemerkt` anlegen.
- Einen Kommentar „Protokoll der Klärung (Datum)“ anhängen: jede Frage, die Antwort, wer sie entschieden hat, der Grund.
- Regeln, die über das Issue hinaus gelten, kommen im Pull Request der Umsetzung in `docs/entscheidungen.md`.

```bash
gh api -X PATCH repos/sebivtt/bingo/issues/<nummer> -F body=@<datei.md>
gh api repos/sebivtt/bingo/issues/<nummer>/comments -F body=@<protokoll.md>
```

## 7. Ein Issue oder mehrere?

Aufteilen, wenn es mehrere Seiten betrifft, die sich einzeln prüfen lassen, wenn erst ein Grundgerüst nötig ist oder wenn die Beschreibung des Pull Requests nicht mehr auf eine Bildschirmseite passen würde. Jeder Teil muss für sich umsetzbar und ausprobierbar sein. Die Teile als Unter-Issues anlegen:

```bash
gh api repos/sebivtt/bingo/issues/<teil> --jq '.id'
gh api repos/sebivtt/bingo/issues/<sammel>/sub_issues -F sub_issue_id=<id des Teils>
```

## 8. Label setzen

Die KI setzt `geklärt` erst, wenn alles davon stimmt:

- „Offene Fragen“ steht auf „Keine“, und die Akzeptanzkriterien sind durch Ausprobieren prüfbar.
- „Szenarien (Datum)“ oder „Szenarien: keine.“ steht im Issue.
- Das Protokoll nennt je Frage, wer entschieden hat. Jede wesentliche Entscheidung hat Sebastians Antwort in seinen eigenen Worten; ohne sie bleibt das Label weg.

```bash
gh api repos/sebivtt/bingo/issues/<nummer>/labels -f 'labels[]=geklärt'
```
