# Betrieb

Wo Bingo im Internet läuft, wie Änderungen dorthin kommen und was Sebastian im Betrieb tun muss. Eingerichtet mit #21 und #22 (Mailversand); warum so: `docs/entscheidungen.md`, Einträge „Betrieb (#2, #21)“ und „Mailversand (#22)“.

## Notfall im Urlaub

Für Sebastian, unterwegs mit dem iPhone. Zuerst „Immer zuerst“, dann der Abschnitt, der zu dem passt, was du siehst. **[iPhone]** heißt: geht in Safari auf dem iPhone. **[Mac]** heißt: braucht den Mac. Die Knöpfe heißen wie im Dezember 2026.

### Immer zuerst

1. **[iPhone]** Nachsehen, ob ein Dienst gestört ist:
   - App und Adresse: https://www.cloudflarestatus.com
   - Anmelden, Spiele, Fotos: https://status.supabase.com
   - Anmelde- und Erinnerungsmails: https://resend-status.com
   - Fehlerbehebungen einspielen: https://www.githubstatus.com

   Steht dort eine Störung, die passt: abwarten, nichts umstellen. Ist nur GitHub gestört, läuft die App normal weiter.
2. **[iPhone]** WLAN ausschalten und die App mit mobilen Daten öffnen, dann jemanden mit einem anderen Handy fragen. Geht es dort, liegt es am Netz oder am einzelnen Handy, nicht an Bingo.

### App lädt nicht

- **Es erscheint gar keine Seite, oder eine Fehlermeldung des Browsers:**
  1. **[iPhone]** Ohne Netz ist das nur normal, wenn die App auf diesem Handy noch nie mit Netz offen war: Einmal mit Netz öffnen, danach startet sie auch ohne und zeigt den letzten Stand (#40). Was man dann abhakt, aufnimmt oder anfragt, wartet auf dem Handy und wird gesendet, sobald die App mit Netz offen ist (#41). Safari und das Symbol auf dem Home-Bildschirm zählen dabei getrennt.
  2. **[iPhone]** Haben alle Netz und Cloudflare meldet keine Störung: weiter bei „Seit der letzten Übernahme kaputt“.
- **Auf einem Handy steht „Pisten-Bingo braucht iOS 16.4 oder neuer“ oder „Dieser Browser ist zu alt“:** Abschnitt „Welche Geräte und Browser“. Bei den anderen läuft die App normal.
- **Die Seite erscheint, aber bei allen steht „Keine Verbindung …“ oder „Das hat nicht geklappt …“:**
  1. **[iPhone]** https://supabase.com/dashboard öffnen, Projekt `bingo`. Ist es als „Paused“ markiert: Abschnitt „Eingeschlafenes Supabase-Projekt wecken“.
  2. **[iPhone]** Steht dort ein Hinweis auf eine überschrittene Grenze: Abschnitt „Bezahlte Stufe im Urlaubsmonat“, „Verbrauch ansehen“.
  3. **[iPhone]** Steht dort ein Hinweis auf eine offene Rechnung: Organisation `SCPP` → „Billing“ → Karte prüfen oder eine andere eintragen → offene Rechnung bezahlen („Pay now“). Dann das Projekt wecken wie in Schritt 1 und unter „Billing“ nachsehen, ob wieder „Pro“ gilt; sonst neu buchen.
  4. **[iPhone]** Nichts davon: weiter bei „Seit der letzten Übernahme kaputt“.
- **Seit der letzten Übernahme kaputt** (vorher ging es, dann hast du einen Pull Request übernommen):
  1. **[iPhone]** Auf GitHub „Actions“ öffnen und den obersten Lauf „Prüfungen“ mit dem Zusatz `main` ansehen. Ist er rot, wurde nichts veröffentlicht: weiter bei „Prüfungen rot“. Läuft er noch, abwarten.
  2. **[iPhone]** Ist er grün, den obersten Lauf „Veröffentlichen“ ansehen. Ist er rot: „Wenn etwas schiefgeht“, die Punkte zum Veröffentlichen.
  3. **[iPhone]** Sind beide grün, den übernommenen Pull Request öffnen und in seiner Beschreibung den Abschnitt „Datenmodell oder Rechte“ lesen. Die Zeile zur Datenschutzerklärung zählt dabei nicht. Nur wenn er mit „Nicht betroffen“ beginnt und das Wort „Migration“ nicht vorkommt, lässt sich die Änderung zurücknehmen:
     - ganz unten „Revert“ → den neuen Pull Request anlegen,
     - warten, bis **alle** Prüfungen grün sind, auch „Vorschau“; ist eine rot, nicht übernehmen,
     - übernehmen. Etwa eine Viertelstunde später läuft wieder die vorige Fassung.
     - Das Issue der zurückgenommenen Änderung wieder öffnen („Reopen issue“) und der KI Bescheid geben.
  4. **[Mac]** Sonst, auch im Zweifel, **nicht** zurücknehmen: Die Datenbank ist schon geändert, das Veröffentlichen würde scheitern. Die KI muss den Fehler beheben.

### Anmelde-Mail kommt nicht

Wer schon angemeldet ist, spielt weiter; betroffen sind nur neue Anmeldungen.

1. **[iPhone]** Im Spam- und Werbeordner nachsehen und die eingetippte Mail-Adresse prüfen.
2. **[iPhone]** Steht in der App „Gerade melden sich viele gleichzeitig an …“, ein paar Minuten warten. Sonst eine Minute warten, dann einmal „Neuen Code schicken“. Nicht öfter: Jede Mail zählt gegen die Grenzen.
3. **[iPhone]** Kommt weiter nichts: „Wenn etwas schiefgeht“, Punkt „Anmelde-Mail kommt nicht an“. Dort steht auch, was hilft, wenn sich niemand mehr anmelden kann.

### Fotos oder Videos laden nicht

1. **[iPhone]** Die App ganz schließen und neu öffnen. Die Links zu Fotos und Videos gelten nur etwa eine Stunde.
2. **[iPhone]** Fehlt nur ein einzelnes Foto oder Video, wurde es vermutlich inzwischen gelöscht, entfernt oder ersetzt. Das ist kein Fehler. Steht dort „Das Foto lädt gerade nicht.“ oder „Das Video lädt gerade nicht.“, die App schließen und mit gutem Netz neu öffnen.
3. **[iPhone]** Lädt bei allen kein Foto und kein Video: Abschnitt „Bezahlte Stufe im Urlaubsmonat“, „Verbrauch ansehen“. Ist eine Grenze überschritten, sperrt Supabase erst nach einer Vorwarnung per Mail, dann aber die ganze App, nicht nur die Fotos.

### Prüfungen rot

Rot bedeutet: Die Änderung kommt nicht online. Die App läuft in der bisherigen Fassung weiter. Einen roten Pull Request trotzdem zu übernehmen hilft nicht, denn veröffentlicht wird nur nach grünen Prüfungen auf `main`.

1. **[iPhone]** Vor dem Übernehmen: den Pull Request öffnen → ganz unten bei den Prüfungen den roten Eintrag antippen, der **nicht** `pruefen` heißt (sondern `grundpruefungen`, `rauchtests` mit einer Nummer oder `vorschau`). Nach dem Übernehmen: „Actions“ → oberster Lauf „Prüfungen“ mit `main`, dort ebenso. `pruefen` ist nur das Gesamtergebnis und wird rot, sobald ein Teil nicht grün ist. Ist sonst nichts rot, wurde ein Teil abgebrochen: weiter bei 3. Der Schritt mit dem roten Kreuz ist gescheitert.
2. **[Mac]** Heißt er „Sicherheitslücken in Paketen“, gibt es eine neue Meldung zu einem fremden Baustein. Das muss nichts mit Bingo oder deinem Fehler zu tun haben. Der KI sagen: „Die Prüfung ‚Sicherheitslücken in Paketen‘ ist rot, behebe das im selben Pull Request.“ Ist er schon übernommen: „… behebe das in einem neuen.“ Was sie darf und wann sie dich fragt: `docs/entscheidungen.md`, 2026-12-29 „Anleitung für den Urlaub (#69)“.
3. **[iPhone]** Heißt er anders: einmal neu starten („Re-run jobs“ → „Re-run failed jobs“) und etwa zehn Minuten warten. Wiederholt werden nur die roten Teile und das Gesamtergebnis. Oft war nur ein Dienst kurz nicht erreichbar.
4. **[Mac]** Bleibt er rot, der KI den Link zum Lauf geben.

### Was vom iPhone aus geht und was nicht

- **[iPhone]** GitHub: Pull Request ansehen, übernehmen und zurücknehmen, Lauf neu starten, Issue anlegen.
- **[iPhone]** Supabase: Projekt wecken, Verbrauch ansehen, Grenzen ändern, Stufe buchen.
- **[iPhone]** Resend: nachsehen, ob eine Mail verschickt wurde.
- **[Mac]** Einen Fehler von der KI beheben lassen. Ob das auch über die Claude-App auf dem iPhone geht, ist für dieses Projekt nicht ausprobiert. Deshalb den Mac mitnehmen oder es bei der Generalprobe ausprobieren.

Ist etwas dringend, das hier nicht steht: Screenshot ohne Namen und Fotos anderer machen, Uhrzeit notieren, nichts löschen.

## Wo was läuft

| Was | Wo | Adresse |
|---|---|---|
| Internet-Adresse `scpisteundprosecco.de` | gekauft bei INWX (Rechnung jährlich), verwaltet bei Cloudflare (Nameserver) | – |
| App, echt | Cloudflare, Worker `bingo` | https://bingo.scpisteundprosecco.de |
| App, Vorschau je Pull Request | Cloudflare, Worker `bingo` | `https://pr-<nummer>-bingo.scpisteundprosecco.workers.dev` |
| Datenbank, echt | Supabase, Projekt `bingo` in der Organisation `SCPP`, Region Frankfurt | – |
| Datenbank, Test | Supabase, Projekt `bingo-test` in der Organisation `SCPP Test`, Region Irland (EU, `eu-west-1`); dort liegen nur Testdaten | – |
| Mailversand (Anmelde-Mails beider Datenbanken, Erinnerungsmails der echten) | Resend, Region Irland (EU) gewählt | Absender `Bingo <bingo@scpisteundprosecco.de>` |
| Prüfungen | GitHub, `.github/workflows/pruefungen.yml` | bei jedem Pull Request und auf `main` |
| Vorschau | GitHub, `.github/workflows/vorschau.yml` | bei jedem Pull Request |
| Veröffentlichen | GitHub, `.github/workflows/veroeffentlichen.yml` | nach grünen Prüfungen auf `main` |
| Fotos und Videos nach 30 Tagen löschen | GitHub, `.github/workflows/loeschen.yml` | jede Nacht gegen 2 bis 3 Uhr, manchmal später |
| Erinnerungsmails verschicken | Supabase, Projekt `bingo`: Programm („Edge Function“) `send-reminders` in Frankfurt, gestartet von der Datenbank | jeden Tag um 12:07 Uhr, dazu eine Stunde davor (Winter) oder danach (Sommer) |
| Nachsehen, ob die Erinnerungsmails liefen | GitHub, `.github/workflows/erinnerungen.yml` | jeden Tag gegen 13:30 Uhr (Winter) bzw. 14:30 Uhr (Sommer), manchmal später |
| Spielstände sichern | Supabase, Projekt `bingo`: Programm `create-backup` in Frankfurt, gestartet von der Datenbank; abgelegt bei Cloudflare (Speicher „R2“, auf die EU festgelegt) | jede Nacht um 2:47 Uhr (Winter) bzw. 3:47 Uhr (Sommer), sobald Schritt F erledigt ist |
| Nachsehen, ob die Sicherung gelang | GitHub, `.github/workflows/sicherung.yml` | jeden Morgen gegen 6:30 Uhr (Winter) bzw. 7:30 Uhr (Sommer), manchmal später |
| Fehlversuche mit Einladungscodes nach 15 Minuten löschen | Supabase, Projekte `bingo` und `bingo-test`: macht die Datenbank selbst, ohne Einrichten | alle 5 Minuten |
| Mitteilungen aufs Handy verschicken | Supabase, Projekt `bingo` (und `bingo-test` für Vorschauen): Programm `send-notifications` in Frankfurt, gestartet von der Datenbank; zugestellt von Apple | sobald ein Spiel startet, nach Schritt G |

Die Hauptadresse `scpisteundprosecco.de` bleibt frei für die Vereinsseite (`sebivtt/scpp-homepage`).

## Wie Änderungen ins Internet kommen

1. **Pull Request:** GitHub bringt neue Datenbankänderungen (Migrationen im Ordner `supabase/migrations`) in die **Testdatenbank**, baut die App mit den Werten der Testdatenbank und lädt sie als Vorschau hoch. Die Vorschau-Adresse bleibt für den Pull Request gleich und zeigt immer den letzten Stand. Die echte App und die echte Datenbank bleiben unberührt.
2. **Übernehmen in `main`:** Sobald die Prüfungen für den neuen Stand grün sind, bringt GitHub die Datenbankänderungen in die **echte Datenbank** und veröffentlicht danach die App unter `bingo.scpisteundprosecco.de`. Das dauert wenige Minuten. Schlagen die Prüfungen fehl, wird nichts veröffentlicht. **Vor dem Übernehmen muss alles grün sein, auch „Vorschau“:** GitHub hindert dich als Eigentümer nicht daran, einen roten Pull Request zu übernehmen (so entschieden in #63).

Vorschauen sind für alle erreichbar, die die Adresse kennen; sie zeigen nur Testdaten.

## Zugangsschlüssel

Alle Schlüssel trägt Sebastian selbst ein; sie stehen nur bei den Diensten und als Geheimnisse bei GitHub, nie im Repo. Die Vorlage `.env.example` enthält nur erfundene Werte.

GitHub hat zwei **Umgebungen** (Sammlungen von Geheimnissen): `preview` für Vorschauen und `production` für das Veröffentlichen. `production` gibt GitHub nur an Abläufe auf `main` heraus; eine Vorschau kommt so nie an die echte Datenbank und nie an die Adresse `scpisteundprosecco.de` mit ihren Einträgen. Was bleibt: Der Cloudflare-Token der Vorschau könnte technisch auch die echte App austauschen (Cloudflare trennt das Hochladen einer Vorschau nicht vom Veröffentlichen). Die Vorschau wartet nicht auf die Prüfungen, sondern startet gleichzeitig mit ihnen. Änderte ein Pull Request den Ablauf `vorschau.yml` versehentlich falsch, würde `tests/unit/betrieb.test.ts` das also erst melden, wenn er schon läuft. Hingenommen, weil Pull Requests nur aus diesem Projekt kommen und fremde Kopien keine Schlüssel bekommen; wer `vorschau.yml` ändert, lässt deshalb vor dem Hochladen die Tests laufen.

| Geheimnis | Wo bei GitHub | Woher | Wofür |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | je Umgebung, zwei verschiedene | Cloudflare, Schritt A7 (`preview`) und A8 (`production`) | App hochladen; nur der von `production` darf Einträge der Adresse ändern |
| `CLOUDFLARE_ACCOUNT_ID` | Repository | Cloudflare, Schritt A6 | App hochladen |
| `SUPABASE_DB_URL` | je Umgebung | Supabase, Schritt B4 | Datenbankänderungen übertragen, abgelaufene Fotos und Videos sperren (#43); geheim, kommt nie in die App |
| `VITE_SUPABASE_URL` | je Umgebung | Supabase, Schritt B5 | Adresse der Datenbank für die App; öffentlich |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | je Umgebung | Supabase, Schritt B5 | öffentlicher Schlüssel für die App (früher „anon key“); die Rechte prüft die Datenbank selbst |

Der geheime Supabase-Schlüssel (`secret` bzw. früher `service_role`) wird nirgends eingetragen. Die Programme für Erinnerungsmails, Sicherung und Mitteilungen bekommen ihn von Supabase selbst.

Für den Speicher der Sicherungen gibt es einen eigenen Cloudflare-Schlüssel, der nur für diesen einen Speicher gilt. Er steht nur bei den Geheimnissen der Programme im Projekt `bingo` (Schritt F), nie bei GitHub.

Für Mitteilungen aufs Handy gibt es je Supabase-Projekt ein Schlüsselpaar, das Sebastian selbst erzeugt (Schritt G). Der geheime Teil steht nur bei den Geheimnissen der Programme, der öffentliche in der Datenbank; ihn bekommt jede App.

Für den Mailversand gibt es drei Resend-Schlüssel. `bingo` und `bingo-test` stehen nur in den Mail-Einstellungen des jeweiligen Supabase-Projekts, `bingo-erinnerungen` nur bei den Geheimnissen der Programme im Projekt `bingo` (Schritt E). Keiner steht bei GitHub. Alle dürfen nur Mails von `scpisteundprosecco.de` verschicken („Sending access“).

## Einrichten (einmalig)

Die Bezeichnungen der Knöpfe sind die vom Dezember 2026; die Dienste ändern sie gelegentlich. Die KI begleitet jeden Schritt im Chat.

**A. Cloudflare** (kostenlos, keine Zahlungsart nötig; anders beim Speicher für Sicherungen, Schritt F)

1. Konto anlegen unter https://dash.cloudflare.com/sign-up.
2. „Domain hinzufügen“ (bzw. „Onboard a domain“): `scpisteundprosecco.de`, Tarif „Free“. Am Ende zeigt Cloudflare zwei Nameserver (Namen wie `xyz.ns.cloudflare.com`).
3. Bei INWX: unter „Domains“ die Adresse wählen, „Nameserver“ auf „Externe Nameserver“ stellen und die beiden von Cloudflare eintragen. Ist bei INWX DNSSEC eingeschaltet, vorher ausschalten.
4. Warten, bis Cloudflare per Mail meldet, dass die Adresse aktiv ist (Minuten bis 24 Stunden).
5. Links „Workers & Pages“ öffnen. Fragt Cloudflare nach einer „workers.dev subdomain“, einen Namen ohne Personennamen wählen; sonst steht rechts unter „Subdomain“ ein vorgeschlagener, der sich dort ändern lässt. Gewählt: `scpisteundprosecco` (03.12.2026).
6. „Erstellen“ → „Worker“ → „Hello World“ → Name `bingo` → „Bereitstellen“. Danach im Worker `bingo` → „Einstellungen“ → „Domains und Routen“ → „Vorschau-URLs“ einschalten. (Die Vorschau braucht einen vorhandenen Worker; die erste Veröffentlichung ersetzt „Hello World“ durch Bingo. Bis dahin zeigt `bingo.scpisteundprosecco.workers.dev` „Hello World“; danach ist diese Adresse aus.) Auf der Übersicht von „Workers & Pages“ steht rechts die **Account ID**: kopieren.
7. **Token für Vorschauen:** Oben rechts aufs Profil → „Profil“ → „API-Token“ → „Token erstellen“ → ganz unten „Benutzerdefiniertes Token erstellen“. Name `bingo-vorschau`. Berechtigung: „Konto“ → „Workers-Skripte“ → „Bearbeiten“. Kontoressourcen: das eigene Konto. Keine Zonen. „Weiter zur Übersicht“ → „Token erstellen“ → den Token kopieren; er wird nur einmal angezeigt.
8. **Token fürs Veröffentlichen:** wieder „Token erstellen“ → Vorlage „Cloudflare Workers bearbeiten“. Name `bingo-veroeffentlichen`. Bei „Kontoressourcen“ das eigene Konto, bei „Zonenressourcen“ „Bestimmte Zone“ → `scpisteundprosecco.de`. Unter „Berechtigungen“ eine Zeile ergänzen: „Zone“ → „DNS“ → „Bearbeiten“ (damit Cloudflare die Unteradresse `bingo` selbst anlegen kann). Die Zeile „Workers R2-Speicher“ („Workers R2 Storage“) löschen: Damit käme GitHub an Speicher in diesem Konto (#116). „Weiter zur Übersicht“ → „Token erstellen“ → kopieren.

**B. Supabase** (kostenlos)

1. Konto anlegen unter https://supabase.com/dashboard.
2. Organisation `SCPP`, Tarif „Free“, darin ein Projekt `bingo`, Region „Central EU (Frankfurt)“. Das Datenbank-Passwort mit „Generate a password“ erzeugen und im Passwort-Manager speichern.
3. Eine zweite Organisation `SCPP Test`, Tarif „Free“, darin ein Projekt `bingo-test`, Region in der EU (das bestehende liegt in Irland, `eu-west-1`), eigenes Passwort. (Zwei Organisationen, damit die bezahlte Stufe im Urlaub nur für die echte Datenbank gilt; ein kostenloses Konto darf zwei Projekte haben.)
4. Je Projekt oben „Connect“ → „Session pooler“ → die Verbindungsadresse kopieren (beginnt mit `postgresql://postgres.`) und darin `[YOUR-PASSWORD]` durch das Passwort aus Schritt 2 bzw. 3 ersetzen. Das ist `SUPABASE_DB_URL`.
5. Je Projekt unter „Project Settings“ → „API Keys“ den **Publishable key** (beginnt mit `sb_publishable_`) und unter „Data API“ die **Project URL** kopieren. Gemeint ist nur die Grundadresse `https://<kennung>.supabase.co`, ohne `/rest/v1` und ohne Schrägstrich am Ende; mit einer anderen Adresse bricht das Bauen der App mit einer Meldung ab (seit #3).

**C. GitHub** (im Repo `sebivtt/bingo` unter „Settings“)

1. „Environments“ → „New environment“ → Name `preview` → „Configure environment“. Unten „Add environment secret“ für die drei Werte von `bingo-test` (`SUPABASE_DB_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) und `CLOUDFLARE_API_TOKEN` mit dem Token aus Schritt A7.
2. „Environments“ → „New environment“ → Name `production`. Bei „Deployment branches and tags“ „Selected branches and tags“ wählen und `main` hinzufügen. Dann dieselben vier Geheimnisse: die drei Werte von `bingo` und `CLOUDFLARE_API_TOKEN` mit dem Token aus Schritt A8.
3. „Secrets and variables“ → „Actions“ → „New repository secret“: `CLOUDFLARE_ACCOUNT_ID` (Schritt A6).

Danach den Ablauf „Vorschau“ eines offenen Pull Requests neu starten („Actions“ → Lauf → „Re-run jobs“).

**D. Mailversand mit Resend** (kostenlos, keine Zahlungsart nötig; eingerichtet mit #22)

1. Konto anlegen unter https://resend.com/signup.
2. Links „Domains“ → „Add domain“: `scpisteundprosecco.de`, Region „Ireland (eu-west-1)“. Resend zeigt danach die nötigen Einträge (Schlüssel unter `resend._domainkey`, Absenderprüfung unter `send`).
3. Unter „DNS Records“ „Auto configure“ (mit Cloudflare-Wolke) wählen, bei Cloudflare anmelden und die Änderungen bestätigen; Resend legt die Einträge dann selbst an. Nur falls das scheitert: „Manual setup“ und je Eintrag bei Cloudflare → `scpisteundprosecco.de` → „DNS“ → „Datensätze“ → „Datensatz hinzufügen“: Typ, Name, Inhalt (und bei MX die Priorität) genau wie bei Resend. Den Namen ohne `.scpisteundprosecco.de` eingeben, Cloudflare ergänzt ihn. Danach in jedem Fall von Hand den DMARC-Eintrag anlegen, den „Auto configure“ nicht mitbringt: Typ `TXT`, Name `_dmarc`, Inhalt `v=DMARC1; p=none;`. Er hilft, dass iCloud und andere die Mails nicht als Spam einordnen.
4. Bei Resend „Verify DNS Records“ drücken und warten, bis die Adresse „Verified“ ist (Minuten bis einige Stunden).
5. Links „API Keys“ → „Create API Key“: Name `bingo-test`, Permission „Sending access“, Domain `scpisteundprosecco.de` → „Add“ → den Schlüssel kopieren (beginnt mit `re_`, wird nur einmal angezeigt) und gleich in Schritt 6 eintragen. Danach dasselbe mit Name `bingo` für das echte Projekt.
6. Je Supabase-Projekt (`bingo-test` mit dem Schlüssel `bingo-test`, `bingo` mit dem Schlüssel `bingo`): „Authentication“ → „Emails“ → Reiter „SMTP Settings“ → „Enable custom SMTP“ einschalten und eintragen:

   | Feld | Wert |
   |---|---|
   | Sender email address | `bingo@scpisteundprosecco.de` |
   | Sender name | `Bingo` |
   | Host | `smtp.resend.com` |
   | Port number | `465` |
   | Minimum interval per user | `60` (unverändert) |
   | Username | `resend` |
   | Password | der Resend-Schlüssel des Projekts |

   „Save changes“.
7. Probe je Projekt: „Authentication“ → „Users“ → „Add user“ → „Send invitation“ → die eigene Mail-Adresse. Die Mail „You have been invited“ kommt von „Bingo“ im Posteingang an (in iCloud prüfen: nicht im Ordner „Werbung“ bzw. „Junk“). Den Link darin nicht öffnen; Einladungen nutzt die App nicht. Bei Resend unter „Emails“ steht die Mail als „Delivered“. Danach den Probe-Nutzer im Projekt `bingo` wieder löschen (Zeile → „…“ → „Delete user“), damit die echte Datenbank leer bleibt.
8. **Anmelde-Mail und Rückweg in die App** (mit #3), je Supabase-Projekt. Von Hand, weil GitHub keinen Supabase-Zugangsschlüssel hat (`docs/entscheidungen.md`, „Mailversand (#22)“, KI Nr. 5). Dieselben Werte gelten für die lokale Datenbank (`supabase/config.jsonc`); ein Test meldet, wenn beide auseinanderlaufen.
   1. „Authentication“ → „Emails“ → Reiter „Templates“ → „Confirm sign up“:
      - „Subject“: `Dein Pisten-Bingo-Code: {{ .Token }}` (seit #38; vorher „Bingo“. Ändert sich Betreff oder Datei, diesen Schritt 1 in beiden Projekten wiederholen.)
      - „Body“: oben auf die Ansicht **„Source“** umschalten (dort steht Text mit Zeichen wie `<p>`), alles darin löschen und den ganzen Inhalt der Datei `supabase/templates/anmelde-code.html` einfügen. Auf GitHub: Datei öffnen → oben rechts „Copy raw file“. Die Zeichen wie `<p>` müssen mit hinein, sonst steht die Mail in einer Zeile.
      - „Save changes“. Dann dasselbe bei „Magic link“. Neue Konten bekommen die erste Vorlage, bestehende die zweite; beide sind gleich.
   2. „Authentication“ → „Sign In / Providers“ → Zeile „Email“ anklicken; rechts im geöffneten Bereich „Email OTP Expiration“ auf `3600` (Sekunden, eine Stunde) und „Email OTP Length“ auf `6`. Im selben Bereich bleibt „Confirm email“ **eingeschaltet** (seit #56 auch lokal). Nie ausschalten: Sonst bekäme jeder an der App vorbei sofort ein angemeldetes Konto zu einer fremden Mail-Adresse. „Save“.
   3. „Authentication“ → „URL Configuration“: Im Projekt `bingo` ist „Site URL“ `https://bingo.scpisteundprosecco.de`, keine weiteren „Redirect URLs“. Im Projekt `bingo-test` ist „Site URL“ `http://localhost:5173` und unter „Redirect URLs“ steht `https://pr-*-bingo.scpisteundprosecco.workers.dev/**`. Der Link in der Mail führt so zur Vorschau zurück, von der aus der Code angefordert wurde; eine Adresse, die hier nicht steht, ersetzt Supabase durch die „Site URL“.
   4. Probe im Projekt `bingo-test` über die Vorschau eines Pull Requests: Code anfordern; die Mail „Dein Pisten-Bingo-Code: …“ kommt an, Code und Link führen in die App.

**E. Erinnerungsmails** (mit #115), einmalig, sobald zweierlei erledigt ist: #115 ist übernommen und „Veröffentlichen“ grün, und der Text aus https://github.com/sebivtt/scpp-homepage/issues/138 steht in der Datenschutzerklärung. Ab Schritt 4 gehen echte Mails hinaus. Alles nur im Projekt `bingo`, **nie in `bingo-test`**: Dort passiert ohne diese Angaben nichts, und so soll es bleiben. Solange E nicht erledigt ist, geht keine Erinnerung hinaus, und GitHub meldet das jeden Tag in einem Issue; das ist bis dahin in Ordnung. Die Knöpfe bei Supabase hat die KI nur nachgelesen, nicht selbst gesehen; heißt einer anders, der KI ein Bildschirmfoto ohne Schlüssel schicken.

1. **Schlüssel bei Resend:** https://resend.com/api-keys öffnen → „Create API Key“: Name `bingo-erinnerungen`, Permission „Sending access“, Domain `scpisteundprosecco.de` → „Add“. Zu sehen ist einmalig ein Schlüssel, der mit `re_` beginnt. Kopieren und für Schritt 4 bereithalten, nirgends sonst ablegen.
2. **Programm einsetzen:** https://supabase.com/dashboard → Projekt `bingo` → „Edge Functions“ → „Deploy a new function“ → „Via Editor“.
   1. Als Name genau `send-reminders` eintragen.
   2. Den Beispieltext ganz löschen und den Inhalt dieser Datei einfügen: https://github.com/sebivtt/bingo/blob/main/supabase/functions/send-reminders/index.ts (oben rechts „Copy raw file“).
   3. „Deploy function“. Danach steht `send-reminders` in der Liste.
   4. `send-reminders` öffnen → „Details“ → „Verify JWT …“ **ausschalten** und speichern. Das Programm prüft selbst ein eigenes Geheimnis (Schritt 3); der Schalter würde die Datenbank aussperren.
3. **Geheimnis erzeugen und in der Datenbank hinterlegen:** links „SQL Editor“, diese vier Zeilen einfügen. Darin `KENNUNG` durch die Kennung des Projekts ersetzen: den Teil der „Project URL“ (Schritt B5) zwischen `https://` und `.supabase.co`. Dann „Run“; fragt Supabase wegen `delete` nach, bestätigen (gelöscht wird nur ein früherer Versuch).

   ```sql
   delete from vault.secrets where name in ('reminders_url', 'reminders_secret');
   select vault.create_secret('https://KENNUNG.supabase.co/functions/v1/send-reminders', 'reminders_url');
   select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'reminders_secret');
   select decrypted_secret from vault.decrypted_secrets where name = 'reminders_secret';
   ```

   Zu sehen ist eine lange Folge aus Buchstaben und Ziffern: das Geheimnis. Kopieren.
4. **Dem Programm beides geben:** „Edge Functions“ → „Secrets“ → zwei Einträge anlegen und speichern: `REMINDER_SECRET` mit dem Geheimnis aus Schritt 3, `RESEND_API_KEY` mit dem Schlüssel aus Schritt 1.
5. **Ausprobieren:** wieder „SQL Editor“, diese Zeile einfügen und „Run“. Ist gerade ein beendetes Spiel mit Fotos da, gehen dabei echte Mails an dessen Mitspieler.

   ```sql
   select public.start_reminders();
   ```

   Eine Minute warten, dann diese Zeile:

   ```sql
   select ran_at at time zone 'Europe/Berlin' as lauf, ok from public.last_run('reminders');
   ```

   Zu sehen ist eine Zeile mit der Uhrzeit von eben und `true`. Kommt keine Zeile oder eine alte Uhrzeit: Schritt 2 bis 4 prüfen (Name, `KENNUNG`, Schalter, dasselbe Geheimnis an beiden Stellen). Wer Schritt 3 wiederholt, bekommt ein neues Geheimnis und trägt es auch in Schritt 4 neu ein. Steht dort `false`: „Edge Functions“ → `send-reminders` → „Logs“, dort steht der Grund.
6. **GitHub nachsehen lassen:** GitHub → „Actions“ → links „Erinnerungsmails prüfen“ → „Run workflow“ → „Run workflow“. Nach etwa einer Minute ist der Lauf grün.

**F. Nächtliche Sicherung** (mit #116), einmalig. Erst, wenn alles davon erledigt ist:

- #116 ist übernommen und „Veröffentlichen“ grün.
- Die drei Fragen an Sebastian in #116 sind beantwortet: Halbsatz in der Datenschutzerklärung und Sperre für `lokal/sicherungen` (https://github.com/sebivtt/bingo/issues/116#issuecomment-8241646407), eigenes Cloudflare-Konto (https://github.com/sebivtt/bingo/issues/116#issuecomment-8242242131). Was daraus folgt, ist umgesetzt.
- Sebastian ist einverstanden, eine Zahlungsart zu hinterlegen: Cloudflare verlangt sie für den Speicher, auch im kostenlosen Umfang (10 GB, 1 Million Schreibvorgänge im Monat). Darüber hinaus kostet es Geld, eine Obergrenze gibt es nicht; eine Sicherung hat höchstens ein paar MB, 30 davon bleiben weit darunter. Die Zahlungsart trägt nur Sebastian selbst ein.

Ab Schritt 10 entstehen echte Sicherungen mit allen Mail-Adressen. Auf dem Mac gehören sie nur in den Ordner `lokal/sicherungen`: Dort weist Claude Code das Lesen ab (#129), was vor Versehen schützt, nicht vor jedem Weg; mehr dazu unter „Sicherung zurückspielen“. Alles nur im Projekt `bingo`, **nie in `bingo-test`**. Solange F nicht erledigt ist, entsteht keine Sicherung, und GitHub meldet das jeden Morgen in einem Issue; das ist bis dahin in Ordnung. Die Knöpfe hat die KI nur nachgelesen, nicht selbst gesehen; heißt einer anders, der KI ein Bildschirmfoto ohne Schlüssel schicken.

1. **Cloudflare-Konto:** https://dash.cloudflare.com öffnen. Hat Sebastian sich für ein eigenes Konto entschieden: „Accounts“ → „Create Account“, Name `Bingo Sicherung`, und dieses Konto öffnen. Sonst das vorhandene öffnen.
2. **Speicher freischalten:** links „R2 Object Storage“ (bzw. „R2-Objektspeicher“) → „Overview“. Cloudflare fragt nach der Zahlungsart. Danach zeigt die Seite einen Knopf „Create bucket“.
3. **Speicher anlegen:** „Create bucket“ → Name `bingo-sicherung`. Bei „Location“ **„Specify jurisdiction“** wählen und darin **„European Union (EU)“**; nicht „Automatic“ und nicht nur einen „Location hint“. Das lässt sich später nicht mehr ändern. „Standard“ lassen → „Create bucket“.
4. **Nachsehen:** Speicher `bingo-sicherung` → „Settings“.
   - Als Ort bzw. „Jurisdiction“ steht dort „European Union (EU)“. Steht dort etwas anderes: Speicher löschen und Schritt 3 wiederholen. In einen Speicher ohne diese Festlegung kann das Programm nichts ablegen.
   - „Public access“ (bzw. „Public Development URL“ und „Custom Domains“) ist aus: „Disabled“ oder „not allowed“, keine Adresse eingetragen. So lassen.
5. **Automatisch löschen:** auf derselben Seite „Object Lifecycle Rules“ → „Add rule“. Name `nach-29-tagen-loeschen`, kein „Prefix“ (gilt für alles), „Delete uploaded objects after“ **29** „Days“ → „Save changes“. Danach steht die Regel in der Liste, eingeschaltet („Enabled“). 29 statt 30, weil Cloudflare Abgelaufenes meist erst innerhalb eines Tages danach entfernt. Die Regel, die schon dort steht (abgebrochene Uploads nach 7 Tagen), bleibt.
6. **Schlüssel für diesen Speicher:** zurück zu „R2 Object Storage“ → „Overview“ → bei „API Tokens“ „Manage“ → „Create Account API token“. Name `bingo-sicherung`, Permission **„Object Read & Write“**, **„Apply to specific buckets only“** → `bingo-sicherung`, „TTL“ „Forever“ → „Create“. Zu sehen sind einmalig „Access Key ID“ und „Secret Access Key“. Die Seite für Schritt 8 offen lassen; nirgends sonst ablegen.
7. **Programm bei Supabase einsetzen:** https://supabase.com/dashboard → Projekt `bingo` → „Edge Functions“ → „Deploy a new function“ → „Via Editor“.
   1. Als Name genau `create-backup` eintragen.
   2. Den Beispieltext ganz löschen und den Inhalt dieser Datei einfügen: https://github.com/sebivtt/bingo/blob/main/supabase/functions/create-backup/index.ts (oben rechts „Copy raw file“).
   3. „Deploy function“. Danach steht `create-backup` in der Liste.
   4. `create-backup` öffnen → „Details“ → „Verify JWT …“ **ausschalten** und speichern. Das Programm prüft selbst ein eigenes Geheimnis; der Schalter würde die Datenbank aussperren.
8. **Dem Programm die Angaben geben:** „Edge Functions“ → „Secrets“ → vier Einträge anlegen und speichern:

   | Name | Wert |
   |---|---|
   | `R2_ACCOUNT_ID` | „Account ID“ des Kontos aus Schritt 1: 32 Zeichen aus Ziffern und a bis f, bei Cloudflare unter „R2 Object Storage“ → „Overview“ |
   | `R2_BUCKET` | `bingo-sicherung` |
   | `R2_ACCESS_KEY_ID` | „Access Key ID“ aus Schritt 6 |
   | `R2_SECRET_ACCESS_KEY` | „Secret Access Key“ aus Schritt 6 |

9. **Dem Schlüssel zum Veröffentlichen das Recht auf Speicher nehmen:** Cloudflare → oben rechts Profil → „API-Token“ → `bingo-veroeffentlichen` → „…“ → „Bearbeiten“. Steht dort eine Zeile „Workers R2-Speicher“ („Workers R2 Storage“), sie entfernen und speichern. Der Token selbst bleibt gleich, bei GitHub ändert sich nichts.
10. **Geheimnis erzeugen und in der Datenbank hinterlegen:** links „SQL Editor“, diese vier Zeilen einfügen. Darin `KENNUNG` wie in Schritt E3 durch die Kennung des Projekts ersetzen. Dann „Run“; fragt Supabase wegen `delete` nach, bestätigen (gelöscht wird nur ein früherer Versuch).

   ```sql
   delete from vault.secrets where name in ('backup_url', 'backup_secret');
   select vault.create_secret('https://KENNUNG.supabase.co/functions/v1/create-backup', 'backup_url');
   select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'backup_secret');
   select decrypted_secret from vault.decrypted_secrets where name = 'backup_secret';
   ```

   Zu sehen ist eine lange Folge aus Buchstaben und Ziffern: das Geheimnis. Kopieren und unter „Edge Functions“ → „Secrets“ als fünften Eintrag `BACKUP_SECRET` speichern.
11. **Ausprobieren:** wieder „SQL Editor“, diese Zeile einfügen und „Run“. Dabei entsteht die erste echte Sicherung.

    ```sql
    select public.start_backup();
    ```

    Eine Minute warten, dann diese Zeile:

    ```sql
    select ran_at at time zone 'Europe/Berlin' as lauf, ok from public.last_run('backup');
    ```

    Zu sehen ist eine Zeile mit der Uhrzeit von eben und `true`; bei Cloudflare liegt im Speicher eine Datei `bingo-….json.gz`. Kommt keine Zeile oder eine alte Uhrzeit: Schritt 7, 8 und 10 prüfen (Name, `KENNUNG`, Schalter, dasselbe Geheimnis an beiden Stellen). Steht dort `false`: Abschnitt „Wenn etwas schiefgeht“, „Nächtliche Sicherung ausgefallen“.
12. **Nicht öffentlich?** Bei Cloudflare die Datei anklicken. Zeigt die Seite eine Adresse, die mit `https://` beginnt, sie kopieren und in einem privaten Fenster öffnen: Es erscheint eine Fehlermeldung, keine Datei.
13. **GitHub nachsehen lassen:** GitHub → „Actions“ → links „Sicherung prüfen“ → „Run workflow“ → „Run workflow“. Nach etwa einer Minute ist der Lauf grün.

**G. Mitteilungen aufs Handy** (mit #117 und #118). **Schon eingerichtet, und nur das Programm ist neu?** Dann nicht alles wiederholen, sondern nur, was im Abschnitt „Mitteilungen aufs Handy“ unter „Ändert sich das Programm“ steht. **Noch nicht?** Dann alles hier. Zuerst im Projekt `bingo-test`, um es mit der Vorschau auf dem eigenen iPhone auszuprobieren; das geht, sobald der Lauf „Vorschau“ des Pull Requests grün ist. Danach dasselbe im Projekt `bingo`, aber erst, wenn der Pull Request übernommen, „Veröffentlichen“ grün ist **und** der Text aus https://github.com/sebivtt/scpp-homepage/issues/137 in der Datenschutzerklärung steht. Solange G fehlt, zeigt die App den Abschnitt „Meine Mitteilungen“ nicht, und niemand kann etwas einschalten. Es kostet nichts, und ein Konto bei Apple ist nicht nötig. Die Knöpfe bei Supabase hat die KI nur nachgelesen, nicht selbst gesehen; heißt einer anders, der KI ein Bildschirmfoto ohne Schlüssel schicken.

Jedes Projekt bekommt **eigene** Schlüssel; für das zweite alle Schritte neu machen.

1. **In den Ordner des Projekts wechseln.** Auf dem Mac das Terminal öffnen. Danach steht `Bingo` in der Zeile vor dem Cursor:
   ```bash
   cd ~/Entwicklung/Bingo
   ```
2. **Schlüssel erzeugen,** in vier Befehlen. Der erste holt den neuesten Stand von GitHub; am Ende steht wieder die Eingabezeile:
   ```bash
   git fetch origin
   ```
   Der zweite wechselt dorthin; zu sehen ist eine Zeile mit „HEAD is now at …“. **Ist der Pull Request noch nicht übernommen,** statt `origin/main` hier `origin/claude/setze-117-um` schreiben:
   ```bash
   git switch --detach origin/main
   ```
   Der dritte erzeugt die Schlüssel. Zu sehen sind zwei Zeilen, „Öffentlich: …“ und „Geheim: …“. Das Fenster bis Schritt 6 offen lassen und den geheimen Schlüssel nirgends sonst ablegen:
   ```bash
   node scripts/notification-keys.ts
   ```
   Der vierte wechselt zurück; zu sehen ist „Switched to branch 'main'“:
   ```bash
   git switch main
   ```
3. **Programm einsetzen:** https://supabase.com/dashboard → das Projekt → „Edge Functions“ → „Deploy a new function“ → „Via Editor“.
   1. Als Name genau `send-notifications` eintragen.
   2. Den Beispieltext ganz löschen und den Inhalt dieser Datei einfügen (oben rechts „Copy raw file“): https://github.com/sebivtt/bingo/blob/main/supabase/functions/send-notifications/index.ts. Vor dem Übernehmen gibt es sie nur im Pull Request: dort „Files changed“ → die Datei `send-notifications/index.ts` → „…“ → „View file“.
   3. „Deploy function“. Danach steht `send-notifications` in der Liste.
   4. `send-notifications` öffnen → „Details“ → „Verify JWT …“ **ausschalten** und speichern. Das Programm prüft selbst ein eigenes Geheimnis; der Schalter würde die Datenbank aussperren.
4. **In der Datenbank hinterlegen:** links „SQL Editor“, diese fünf Zeilen einfügen. Darin `KENNUNG` wie in Schritt E3 durch die Kennung **dieses** Projekts ersetzen und `OEFFENTLICH` durch das, was in Schritt 2 hinter „Öffentlich: “ steht. Dann „Run“; fragt Supabase wegen `delete` nach, bestätigen (gelöscht wird nur ein früherer Versuch).

   ```sql
   delete from vault.secrets where name in ('notifications_url', 'notifications_secret', 'notifications_public_key');
   select vault.create_secret('https://KENNUNG.supabase.co/functions/v1/send-notifications', 'notifications_url');
   select vault.create_secret('OEFFENTLICH', 'notifications_public_key');
   select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'notifications_secret');
   select decrypted_secret from vault.decrypted_secrets where name = 'notifications_secret';
   ```

   Zu sehen ist eine lange Folge aus Buchstaben und Ziffern: das Geheimnis. Kopieren.
5. **Dem Programm beides geben:** „Edge Functions“ → „Secrets“ → zwei Einträge anlegen und speichern: `NOTIFICATION_SECRET` mit dem Geheimnis aus Schritt 4, `VAPID_KEY` mit allem, was in Schritt 2 hinter „Geheim: “ steht (eine lange Folge mit einem Punkt darin).
6. **Terminal leeren,** damit der geheime Schlüssel nicht stehen bleibt; das Fenster danach schließen:
   ```bash
   clear
   ```
7. **Ausprobieren** mit zwei Konten: Auf dem iPhone die App (für `bingo-test` die Vorschau) auf den Home-Bildschirm legen, von dort öffnen, anmelden und einem Spiel des zweiten Kontos beitreten. Unten im Spiel „Mitteilungen einschalten“ → im Fenster des iPhones „Erlauben“; danach steht dort „Auf diesem Gerät eingeschaltet.“ App schließen und das Spiel am Computer mit dem zweiten Konto starten. Nach wenigen Sekunden erscheint die Mitteilung; ein Tipp öffnet das Spiel. Kommt nichts: Abschnitt „Wenn etwas schiefgeht“, „Mitteilungen kommen nicht an“.

Die Schlüssel später nicht ohne Grund neu erzeugen: Danach muss jeder die Mitteilungen neu einschalten.

## Mailversand: Grenzen und Einstellungen

Supabase verschickt die Anmelde-Mails (#3) nicht selbst, sondern über Resend, weil der eingebaute Versand von Supabase nur wenige Mails je Stunde und nur an Mitglieder der Organisation erlaubt. Text der Mail: Schritt D8. Die Erinnerungsmails (#115) schickt ein eigenes Programm bei Supabase direkt an Resend; für sie gelten nur die Grenzen von Resend.

- **Resend, kostenlose Stufe:** 100 Mails am Tag und 3.000 im Monat für beide Projekte zusammen, bis zu drei eigene Adressen (genutzt: `scpisteundprosecco.de`). Die verschickten Mails samt Empfänger-Adresse hält Resend 30 Tage vor, und zwar in den USA. Als Versandregion ist Irland gewählt; ob jede Mail tatsächlich von dort abgeht, ist nicht nachgeprüft. Sebastian hat das am 04.12.2026 für NFA-03 hingenommen (#22). Erinnerungsmails gehen höchstens 60 am Tag hinaus, damit für Anmelde-Mails welche übrig bleiben; weitere kommen am nächsten Tag.
- **Supabase:** je Projekt höchstens 30 Mails pro Stunde (einstellbar unter „Authentication“ → „Rate Limits“ → „Rate limit for sending emails“) und je Mail-Adresse höchstens eine Mail pro Minute. Eine Person braucht bis zu zwei Codes, einen für Safari und einen für die App auf dem Home-Bildschirm; für eine Gruppe, die sich gleichzeitig anmeldet, reichen 30 deshalb nicht. Was vor der Anreise zu tun ist: „Vor der Anreise“ unten.
- **Supabase, gemeinsames WLAN:** Anmeldungen und Code-Prüfungen sind zusätzlich je Internet-Adresse („IP address“) begrenzt, voreingestellt auf je 30 in 5 Minuten. In einem WLAN haben alle dieselbe Adresse. Lokal nachgestellt (30.12.2026): 20 Personen auf einmal kommen alle hinein; fordern sie gleich darauf für das zweite Gerät noch einen Code an, müssen 10 von ihnen ein paar Minuten warten.
- **Abgelehntes Ändern der Mail-Adresse (#92):** Versucht jemand an der App vorbei, seine Mail-Adresse zu ändern, lehnt die Datenbank das ab, Supabase verschickt aber trotzdem eine Mail („Confirm your new email address“, der Link darin ist ungültig). Sie zählt bei der Stundengrenze und bei den Grenzen von Resend mit. Das bleibt so bis #28.
- **Antworten** auf die Mails kommen nirgends an: Für `bingo@scpisteundprosecco.de` gibt es kein Postfach.
- **Einträge bei Cloudflare:** Resend nutzt die Unteradresse `send.scpisteundprosecco.de` und den Schlüsseleintrag `resend._domainkey`. Die Hauptadresse bleibt für ein späteres Vereinspostfach frei (`sebivtt/scpp-homepage`); ein solches braucht eigene Einträge, und der SPF-Eintrag von Resend stört es nicht.
- Die lokale Datenbank auf dem Mac verschickt keine echten Mails; sie landen in einem Test-Postfach unter http://127.0.0.1:54324 (`docs/entscheidungen.md`, „Anmeldung (#3)“).
- Die App sperrt „Neuen Code schicken“ 60 Sekunden lang, passend zur Grenze von Supabase je Mail-Adresse. Fordert jemand kurz nacheinander auf zwei Geräten einen Code an, kommt nur eine Mail. Ihr Code gilt für eines der beiden Geräte; auf dem anderen nach einer Minute „Neuen Code schicken“ antippen.
- Ist die Stundengrenze oder die Grenze je Internet-Adresse erreicht, zeigt die App: „Gerade melden sich viele gleichzeitig an. Versuch es in ein paar Minuten noch einmal.“ (#67)

### Vor der Anreise

Die höhere Stundengrenze gilt nur vorübergehend, damit Fremde nicht dauerhaft viele Mails auslösen können. Höchstens 100: Mehr verschickt Resend am Tag ohnehin nicht, für beide Projekte zusammen, und auch erneut angeforderte Mails zählen mit.

**Kurz vor der Abreise:**

1. https://supabase.com/dashboard öffnen und das Projekt `bingo` wählen (nicht `bingo-test`).
2. Links „Authentication“, dann „Rate Limits“ öffnen. Zu sehen ist eine Liste mit Zahlenfeldern.
3. Bei „Rate limit for sending emails“ steht `30`. Den Wert auf `100` ändern.
4. Auf derselben Seite die beiden Grenzen je „IP address“ ansehen: die für „sign-ups and sign-ins“ und die für „token verifications“ (genauer Wortlaut nicht nachgeprüft). Steht dort 30 oder mehr, nichts ändern; steht dort weniger, `30` eintragen.
5. „Save changes“. Die Seite neu laden: Bei „Rate limit for sending emails“ steht jetzt `100`.

**Der Gruppe weitergeben, möglichst ein paar Tage vorher:** Meldet euch schon zu Hause an und legt die App auf den Home-Bildschirm (Abschnitt „Die App auf dem iPhone“). Dann braucht am ersten Abend kaum noch jemand eine Mail. Dazu den Satz aus „Welche Geräte und Browser“.

**Nach dem ersten Wochenende:** dieselbe Seite öffnen, „Rate limit for sending emails“ auf `30` zurückstellen, „Save changes“.

## Die App auf dem iPhone

In Safari die Adresse öffnen (echt oder Vorschau) → Teilen-Knopf → „Zum Home-Bildschirm“ → „Hinzufügen“. Im Safari von iOS 27 (im Simulator nachgesehen, 30.12.2026) steckt „Teilen“ im Menü links in der Adressleiste und „Zum Home-Bildschirm“ hinter „Mehr anzeigen“. Auf iPhone und iPad zeigt die App diese Schritte selbst: als Zeile zum Aufklappen, sobald man in einem Spiel ist, bis man „Verstanden“ tippt (#73), und immer im Profil (#135). Auf dem Home-Bildschirm steht dann „Pisten-Bingo“ mit dem weißen Berg auf Blauviolett; die App öffnet ohne Adressleiste. Eine Vorschau auf dem Home-Bildschirm bleibt beim Stand ihres Pull Requests und kann danach wieder gelöscht werden.

## Welche Geräte und Browser

Pisten-Bingo läuft ab diesen Fassungen (#72):

**Mindestfassung:** iOS 16.4, Safari 16.4, Chrome 111, Edge 111, Firefox 114.

Auf dem iPhone und iPad zählt immer die Fassung von iOS, auch in Chrome und in WhatsApp. Auf älteren Geräten steht statt der App ein Satz, der das sagt. Eingetragen ist die Mindestfassung in `src/lib/minimumBrowsers.ts`; ein Test meldet, wenn sie dort und hier auseinanderläuft. Firefox 113 liest den Satz noch nicht, obwohl er knapp darunter liegt.

**Der Gruppe vor dem Urlaub schreiben:**

> Pisten-Bingo braucht auf dem iPhone iOS 16.4 oder neuer. Schau bitte vor der Abreise unter „Einstellungen“ → „Allgemein“ → „Softwareupdate“ nach, ob dein iPhone aktuell ist, und öffne den Link einmal zu Hause.

## Eingeschlafenes Supabase-Projekt wecken

Kostenlose Supabase-Projekte schlafen nach einer Woche ohne Nutzung ein. Dann scheitert die Vorschau oder das Veröffentlichen beim Schritt „Datenbankänderungen …“, und die App erreicht ihre Daten nicht.

1. https://supabase.com/dashboard öffnen und das Projekt wählen (`bingo-test` oder `bingo`). Es ist als „Paused“ markiert.
2. „Resume project“ (früher „Restore project“) drücken und warten, bis es wieder „Healthy“ ist (einige Minuten).
3. Den gescheiterten Lauf bei GitHub neu starten („Actions“ → Lauf → „Re-run jobs“).

**Frist:** Nach einem Jahr Schlaf lässt sich ein Projekt nicht mehr wecken, nur noch herunterladen (https://supabase.com/docs/guides/platform/free-project-pausing, nachgelesen am 30.12.2026). Für den Urlaub im März 2027 spielt das keine Rolle: Selbst eine Datenbank, die seit Mitte Dezember 2026 schläft, lässt sich bis Mitte Dezember 2027 wecken. Für die Zeit danach: „Vor dem nächsten Winter: Bingo wecken“.

## Bezahlte Stufe im Urlaubsmonat

Fest eingeplant (`docs/entscheidungen.md`, 2026-12-29 „Anleitung für den Urlaub (#69)“): die Stufe „Pro“ von Supabase für die echte Datenbank, etwa zwei Monate lang. Sie kostet rund 25 $ im Monat, zusammen also rund 50 $; je nach Rechnungsadresse kommt Steuer dazu. Bezahlt wird mit Kreditkarte. Sie schläft nicht ein. Cloudflare bleibt kostenlos.

**Buchen in den ersten Märztagen, spätestens am 04.03.2027:**

1. https://supabase.com/dashboard → Organisation `SCPP` (nie `SCPP Test`) → „Billing“ → „Change subscription plan“ → „Pro“; Zahlungsart eintragen. Es gilt sofort.
2. Auf derselben Seite unter „Cost Control“ prüfen, dass die Ausgabengrenze („Spend Cap“) **eingeschaltet** ist. Dann kosten Datenvolumen und Speicher nichts über den festen Preis hinaus.
3. Prüfen, dass die Karte bis Ende April 2027 gültig ist. Scheitert eine Abbuchung, hält Supabase das Projekt an.

**Kündigen:** erst, wenn alle Fotos und Videos gelöscht sind, und vor der dritten Abbuchung Anfang Mai 2027. Wann und wie: Abschnitt „Nach dem Urlaub: Bingo ruhen lassen“.

**Verbrauch ansehen** (geht auf dem iPhone): Supabase → Organisation `SCPP` → „Usage“. „Egress“ ist das Datenvolumen (alles, was die Handys herunterladen), „Storage Size“ der Speicher. „Cached Egress“ zählt getrennt, mit derselben Grenze wie „Egress“. Im Urlaub alle zwei bis drei Tage nachsehen.

| | kostenlos | „Pro“ | handeln ab |
|---|---|---|---|
| Datenvolumen im Abrechnungsmonat | 5 GB | 250 GB | 4 GB (kostenlos), 200 GB („Pro“) |
| Speicher (Durchschnitt im Abrechnungsmonat) | 1 GB | 100 GB | 0,8 GB (kostenlos), 80 GB („Pro“) |

- **Wert in der kostenlosen Stufe erreicht:** „Pro“ sofort buchen, auch vor März. Das kostet dann vermutlich einen Monat mehr, zusammen rund 75 $; den Abbuchungstag zeigt „Billing“.
- **Wert in „Pro“ erreicht:** Die Gruppe bitten, Videos vorerst nicht mehr anzusehen, und der KI Bescheid geben. Ist die App schon gesperrt, hebt das Ausschalten der Ausgabengrenze die Sperre auf. Dann kostet jedes weitere GB Datenvolumen 0,09 $, ohne Obergrenze. Das ist der letzte Ausweg.

**Schätzung** (grob, nicht gemessen), 30 Personen, jede sieht alles einmal an:

| | Speicher | Datenvolumen |
|---|---|---|
| 20 Fotos je Person | 0,25 GB | 7 GB |
| 5 Videos je Person, in der App aufgenommen | 0,9 GB | 27 GB |
| 5 Videos je Person, alle aus der Mediathek und so groß wie erlaubt | 3,8 GB | 114 GB |

Wer etwas mehrmals ansieht, lädt es vermutlich neu; die Schätzung ist also eher zu niedrig. Auch „Sichern“ (#42) lädt die Dateien noch einmal: Sichern alle ihre eigenen, kommt etwa so viel dazu, wie der Speicher groß ist. Für die kostenlose Stufe ist das zu viel. „Pro“ reicht im Normalfall gut; nur wenn viele große Videos mehrmals angesehen werden, kann das Datenvolumen knapp werden. Deshalb regelmäßig nachsehen. Mengen und Preise: https://supabase.com/pricing, nachgelesen am 29.12.2026.

## Fotos und Videos nach 30 Tagen löschen

Jede Nacht löscht GitHub in der echten Datenbank die Fotos und Videos aller Spiele, die seit mehr als 30 Tagen vorbei sind (#43). Was fällig ist, entscheidet die Datenbank. Einzurichten ist nichts; der Ablauf nutzt die vorhandenen Geheimnisse. In der Testdatenbank läuft er nicht.

- **Einmal nach dem Übernehmen von #43 ausprobieren**, wenn „Veröffentlichen“ grün ist: GitHub → „Actions“ → links „Fotos und Videos löschen“ → „Run workflow“ → „Run workflow“. Nach etwa einer Minute ist der Lauf grün, im Schritt „Abgelaufene Fotos und Videos löschen“ steht „Nichts zu löschen.“
- **Pause nach 60 Tagen:** In öffentlichen Repos schaltet GitHub nächtliche Abläufe ab, wenn 60 Tage lang nichts am Repo passiert, und dann scheitert auch nichts sichtbar. Woran man das rechtzeitig erkennt: „Nach dem Urlaub: Bingo ruhen lassen“, Schritt 1.
- **Schläft die echte Datenbank absichtlich,** scheitert der Ablauf jede Nacht. Deshalb wird er nach dem Urlaub ausgeschaltet (derselbe Abschnitt, Schritt 3).

## Erinnerungsmails

Jeden Mittag schaut die echte Datenbank nach, wer eine Erinnerung bekommt (#115): nach dem Ende der Nachfrist und sieben Tage vor dem Löschen der Fotos und Videos, je Spiel und Person einmal. Ohne Fotos und Videos gibt es keine. In der Testdatenbank und in Vorschauen läuft das nicht.

- **Einrichten:** Schritt E unter „Einrichten“.
- **Wer was bekommt:** Adressen, Titel und Namen gehen nur von Supabase (Frankfurt) an Resend. GitHub fragt täglich nur ab, wann der letzte Lauf war und ob er gelang.
- **Ändert sich das Programm** (`supabase/functions/send-reminders/index.ts`), übernimmt Supabase das nicht von selbst: Schritt E2 mit dem neuen Inhalt wiederholen (`send-reminders` öffnen → „Code“). Die KI sagt es im Pull Request.
- **Ob der Schlüssel von Resend stimmt,** zeigt erst die erste echte Mail, spätestens in der Generalprobe.
- **Pause nach 60 Tagen:** Sie betrifft hier nur das Nachsehen auf GitHub (Ablauf „Erinnerungsmails prüfen“), nicht den Versand.
- **Schläft die echte Datenbank absichtlich,** geht auch keine Erinnerung hinaus, und das Nachsehen scheitert täglich: „Nach dem Urlaub: Bingo ruhen lassen“, Schritt 3.

## Mitteilungen aufs Handy

Wer Mitteilungen auf seinem iPhone eingeschaltet hat, bekommt sie beim Spielstart (#117), wenn ihn jemand um Bestätigung bittet, beim ersten Bingo einer anderen Person und wenn jemand anderes neu gewinnt (#118). Welche, stellt jeder je Spiel unter „Meine Mitteilungen“ ein. Nach dem Ende der Nachfrist kommt aus einem Spiel nichts mehr.

- **Einrichten:** Schritt G unter „Einrichten“.
- **Wer was bekommt:** Supabase (Frankfurt) verschlüsselt jede Mitteilung für das einzelne Gerät und gibt sie an Apple. Apple sieht die Zustelladresse des Geräts, dass Bingo der Absender ist, und den Zeitpunkt, aber nicht den Inhalt. GitHub und Resend bekommen davon nichts. Cloudflare liefert die App aus: Öffnet ein Tipp auf die Mitteilung die geschlossene App, sieht es wie bei jedem Aufruf die Internet-Adresse, dazu die Kennung von Spiel und Anfrage, aber keine Namen, Aufgaben oder Titel. Nur die Schalter („Bestätigungsanfragen“, „Bingos“, „Spielstart“) und wessen Bingo schon gemeldet ist stehen in der nächtlichen Sicherung und liegen damit auch bei Cloudflare.
- **Wie lange:** Die Zustelladresse verschwindet mit dem Abmelden, mit dem Konto oder wenn Apple beim nächsten Versuch meldet, dass es das Gerät so nicht mehr gibt. Wer Mitteilungen nur in den iPhone-Einstellungen ausschaltet und angemeldet bleibt, dessen Adresse bleibt also bis zum nächsten Versuch stehen. Wartende Mitteilungen sind nach dem Verschicken gelöscht. Apple bewahrt eine Mitteilung, die es nicht zustellen kann, verschlüsselt bis zu einem Tag auf.
- **Nur iPhone und iPad:** Android würde über Google zugestellt; das ist nicht vereinbart (#117).
- **Ändert sich das Programm** (`supabase/functions/send-notifications/index.ts`), übernimmt Supabase das nicht von selbst. Die KI sagt es im Pull Request. Nach dem Übernehmen in beiden Projekten, erst `bingo-test`, dann `bingo`:
  1. https://supabase.com/dashboard → das Projekt → „Edge Functions“ → `send-notifications` → „Code“.
  2. Den alten Text ganz löschen und den neuen einfügen; woher, steht in Schritt G3.2.
  3. „Deploy“ antippen. Danach unter „Details“ nachsehen, dass „Verify JWT …“ noch **aus** ist (Schritt G3.4).

  Schlüssel, Geheimnis und SQL aus Schritt G bleiben, wie sie sind, und niemand muss Mitteilungen neu einschalten. **Zuletzt geändert mit #139:** Zum ersten Bingo heißt es „… hat das erste Bingo!“ statt „… hat gewonnen!“. Bis zum Einsetzen kommt weiter der alte Satz; verloren geht nichts.
- **Abschalten für alle:** im Projekt unter „SQL Editor“ `delete from vault.secrets where name like 'notifications_%'; delete from public.push_devices; delete from public.notifications;` ausführen. Das löscht auch alle Zustelladressen, sonst sammelten sich dort Mitteilungen an, die niemand verschickt. Danach geht nichts mehr hinaus, und der Abschnitt verschwindet aus der App; gespielt wird normal weiter. Wieder einschalten: Schritt G.

## Nächtliche Sicherung

Jede Nacht startet die echte Datenbank das Programm `create-backup` bei Supabase (#116). Es sichert alle Konten (Kennung und Mail-Adresse) und Spielstände, ohne Fotos und Videos, legt die Datei bei Cloudflare in der EU ab, liest sie wieder und vergleicht. In der Testdatenbank und in Vorschauen läuft das nicht.

- **Einrichten:** Schritt F unter „Einrichten“.
- **Wer was bekommt:** Die Sicherung geht nur von Supabase (Frankfurt) an Cloudflare (EU). Darin stehen auch, wer wem etwas bestätigt oder mit welchem Grund abgelehnt hat und wer aus einem Spiel entfernt wurde. GitHub fragt jeden Morgen nur ab, wann die letzte Sicherung war und ob sie gelang. Fehlt die der letzten Nacht, ist sie gescheitert oder nicht abfragbar, legt GitHub ein Issue an und weist es Sebastian zu; dazu kommt eine Mail.
- **Löschen:** Cloudflare löscht jede Sicherung nach 29 Tagen, meist innerhalb eines Tages danach. Ob das wirklich geschieht, prüft niemand automatisch; ein Punkt der Generalprobe sieht nach.
- **Ändert sich das Programm** (`supabase/functions/create-backup/index.ts`), übernimmt Supabase das nicht von selbst: Schritt F7 mit dem neuen Inhalt wiederholen (`create-backup` öffnen → „Code“). Die KI sagt es im Pull Request.
- **Grenze:** Das Programm darf 256 MB Speicher nutzen. Bei zwanzig vollen 7×7-Spielen mit je 30 Personen reichte das lokal nicht mehr sicher (`docs/entscheidungen.md`, „Sicherung der Spielstände (#23)“, KI Nr. 10); dann fällt die Sicherung aus, und GitHub meldet es.
- **Pause nach 60 Tagen:** Sie betrifft nur das Nachsehen auf GitHub (Ablauf „Sicherung prüfen“), nicht die Sicherung.
- **Schläft die echte Datenbank absichtlich,** entsteht keine Sicherung, und das Nachsehen scheitert täglich: „Nach dem Urlaub: Bingo ruhen lassen“, Schritt 3. Die letzten Sicherungen sind 30 Tage später gelöscht.

## Sicherung zurückspielen

Eine Sicherung ist eine Datei mit allen Konten (Kennung und Mail-Adresse) und Spielständen, ohne Fotos und Videos (#23). Wer sie öffnet, sieht alle Mail-Adressen: nie weitergeben, nie ins Repo, nie in einen Chat, auch nicht der KI. Nach dem Zurückspielen melden sich alle mit derselben Mail-Adresse neu an und sehen ihre Spiele wieder. Das Programm schreibt alles oder nichts; steht am Ende „Nicht zurückgespielt“, ist nichts geändert. Steht dort „Unklar“, denselben Befehl noch einmal ausführen; das schadet nicht. Lehnt es dann ab, weil schon etwas in der Datenbank steht, und nennt auf beiden Seiten gleich viele Konten und Spiele, hatte es schon geklappt.

**Sperre für die KI (#129):** Claude Code darf nichts lesen, was in `lokal/sicherungen` liegt; die Befehle hier laufen trotzdem, auch wenn die KI sie ausführt. Das schützt vor Versehen, nicht vor jedem Weg: Eine Kopie an einem anderen Ort, etwa in „Downloads“, ein Programm, das die Datei selbst öffnet, und ein Befehl, der das ganze Projekt kopiert, erkennt die Sperre nicht. Deshalb die Datei gleich in den Ordner verschieben, nie in einen Chat ziehen und danach löschen. Sie gilt nur für Claude Code in diesem Projekt, nicht für andere Programme auf dem Mac.

Gebraucht wird der Mac, einmalig vorbereitet nach `README.md`, „App lokal auf dem Mac starten“. Jeder Schritt ist ein Befehl im Terminal, im Ordner des Projekts.

**Ausprobieren, nur mit erfundenen Konten.** Betrifft nur die lokale Datenbank auf dem Mac.

1. Die App lokal starten (`README.md`, „Jedes Mal“, bis die Startseite zu sehen ist), sich mit `anna@example.org` anmelden und ein Spiel anlegen.
2. Ein zweites Terminal-Fenster öffnen, in den Ordner des Projekts wechseln und sichern. Zu sehen sind „Sicherung abgelegt und geprüft“ und eine Zeile „Datei: lokal/sicherungen/bingo-….json.gz“:
   ```bash
   npm run db:backup
   ```
3. Die lokale Datenbank leeren. Nach etwa einer Minute steht dort „Finished supabase db reset“; Annas Konto und Spiel sind weg:
   ```bash
   npx supabase db reset
   ```
4. Zurückspielen, am Ende mit dem Dateinamen aus Schritt 2. Zu sehen ist „Zurückgespielt: Stand vom …“ mit der Anzahl der Konten und Spiele:
   ```bash
   npm run db:restore -- lokal/sicherungen/bingo-….json.gz
   ```
5. Die App im Browser neu laden und noch einmal mit `anna@example.org` anmelden. Das Spiel ist wieder da.

**Im Ernstfall in die echte Datenbank.** Erst möglich, wenn Schritt F unter „Einrichten“ erledigt ist. **Alles, was nach der Sicherung gespielt wurde, ist danach weg.** Deshalb nur, wenn wirklich viel fehlt; fehlt nur ein einzelnes Spiel, zuerst die KI fragen. Vorher der Gruppe Bescheid geben, dass gerade niemand spielt.

1. Den jetzigen Stand noch einmal sichern, falls doch die falsche Datei zurückkommt: Supabase → Projekt `bingo` → „SQL Editor“, diese Zeile einfügen und „Run“:
   ```sql
   select public.start_backup();
   ```
   Eine Minute warten und nachsehen. Zu sehen ist die Uhrzeit von eben und `true`. Steht dort `false` oder eine alte Uhrzeit, **nicht weitermachen**: Ohne diese Sicherung wäre der jetzige Stand nach Schritt 11 endgültig weg. Zuerst „Nächtliche Sicherung ausgefallen“ unter „Wenn etwas schiefgeht“, sonst die KI fragen. Nur wenn die Datenbank gar nicht mehr antwortet, gleich weiter mit Schritt 2:
   ```sql
   select ran_at at time zone 'Europe/Berlin' as lauf, ok from public.last_run('backup');
   ```
2. Das Terminal öffnen und in den Ordner des Projekts wechseln. Danach steht `Bingo` in der Zeile vor dem Cursor:
   ```bash
   cd ~/Entwicklung/Bingo
   ```
3. Den Ordner für die Datei anlegen; er kommt nie ins Repo. Zu sehen ist nichts:
   ```bash
   mkdir -p lokal/sicherungen
   ```
4. Den Ordner von Time Machine ausnehmen (der Datensicherung des Macs), sonst bliebe dort eine Kopie mit allen Mail-Adressen. Zu sehen ist nichts:
   ```bash
   tmutil addexclusion lokal/sicherungen
   ```
5. Die gewünschte Sicherung laden: https://dash.cloudflare.com → Konto aus Schritt F1 → „R2 Object Storage“ → `bingo-sicherung`. Der Name nennt Tag und Uhrzeit in Weltzeit: `bingo-2027-03-06T01-47-…Z` ist die Nacht auf den 06.03.2027, 2:47 Uhr deutscher Zeit. Die mit der Uhrzeit von eben ist der jetzige Stand aus Schritt 1, nicht die gesuchte. Datei anklicken → „Download“. Im Finder aus „Downloads“ in den Ordner `lokal/sicherungen` des Projekts **verschieben**, sodass in „Downloads“ keine Kopie bleibt.
6. Endet die Datei dort auf `.json` statt `.json.gz`, hat Safari sie beim Laden ausgepackt. Dann mit dem richtigen Namen wieder einpacken; zu sehen ist nichts:
   ```bash
   gzip lokal/sicherungen/bingo-….json
   ```
7. Den neuesten Stand des Projekts holen. Am Ende steht „Already up to date.“ oder eine Liste geänderter Dateien:
   ```bash
   git pull origin main
   ```
8. Die Pakete dazu laden. Am Ende steht „found 0 vulnerabilities“:
   ```bash
   npm install
   ```
9. Dem Terminal die Adresse der echten Datenbank geben. Nach dem Befehl passiert scheinbar nichts: Jetzt die Adresse aus Schritt B4 (Projekt `bingo`, mit Passwort) einfügen und die Eingabetaste drücken. Sie bleibt unsichtbar:
   ```bash
   read -rs SUPABASE_DB_URL && export SUPABASE_DB_URL
   ```
10. Erst nur nachsehen, mit dem richtigen Dateinamen. Zu sehen ist „Nicht zurückgespielt …“ und dahinter, wie viele Konten und Spiele jetzt in der Datenbank stehen und wie viele in der Sicherung, mit deren Zeitpunkt. Passt das nicht, ist es die falsche Datei. (Ist die Datenbank ganz leer, wird schon hier zurückgespielt; dann weiter mit Schritt 12.) Eine echte Sicherung nimmt das Programm nur für das Projekt an, aus dem sie stammt, also nie für `bingo-test`:
   ```bash
   npm run db:restore -- lokal/sicherungen/bingo-….json.gz
   ```
11. Zurückspielen. `--ersetzen` löscht dabei alles, was jetzt an Konten und Spielständen in der Datenbank steht. Zu sehen ist „Zurückgespielt: Stand vom …“:
   ```bash
   npm run db:restore -- lokal/sicherungen/bingo-….json.gz --ersetzen
   ```
12. Die Adresse wieder vergessen lassen; zu sehen ist nichts:
   ```bash
   unset SUPABASE_DB_URL
   ```
13. In der App neu anmelden und nachsehen, ob die Spiele stimmen. Dann der Gruppe Bescheid geben: neu anmelden, und wer seit der Sicherung jemanden aus einem Spiel entfernt hat oder ausgetreten ist, tut das noch einmal. Bis dahin sind diese Personen wieder dabei und sehen das Spiel.
14. **Konten, die seit der Sicherung gelöscht wurden, sind wieder da.** Jedes davon noch einmal löschen: „Konto auf Wunsch löschen“ unten. Dasselbe gilt für gelöschte Spiele. Fotos und Videos kommen nicht zurück: Was seit der Sicherung gelöscht wurde, fehlt, und der Verlauf zeigt dort nur, dass es nicht verfügbar ist. Erinnerungsmails, die seit der Sicherung hinausgingen, können noch einmal kommen. Mitteilungen aufs Handy schaltet jeder nach dem Anmelden neu ein.
15. Die Datei vom Mac löschen und den Papierkorb leeren.

Solange das Programm arbeitet, zeigt es nichts an; fällt dabei das Netz aus, sagt es das spätestens nach zwei Minuten (#180). Lehnt das Programm ab, steht der Grund dabei. Bei Adresse oder Passwort: Schritt 9 mit der Adresse aus Schritt B4 wiederholen. „Keine Verbindung …“: außerdem nachsehen, ob das Projekt schläft. Gibt es das Projekt `bingo` gar nicht mehr, nimmt das Programm die Sicherung nirgends an; dann braucht es ein neues Projekt und eine Änderung durch die KI.

## Ruhephase im Urlaub

Während des Urlaubs (ab 05.03.2027 bis zur Rückkehr) übernimmt Sebastian nur Pull Requests, die einen Fehler beheben. Jede Übernahme ändert die echte Datenbank und tauscht die App aus, während gespielt wird; neue Funktionen warten deshalb bis nach dem Urlaub. Geht etwas nicht: Abschnitt „Notfall im Urlaub“.

## Nach dem Urlaub: Bingo ruhen lassen

Entschieden in #70: Sind alle Fotos und Videos gelöscht, ruht Bingo bis zum nächsten Winter. Konten und Spielstände bleiben in der schlafenden Datenbank. Alles geht auf dem iPhone und dauert etwa eine Viertelstunde.

**Die Tage ausrechnen.** Es zählt das Ende des **letzten** Spiels, auch wenn du darin nicht mitspielst:

| | Regel | Beispiel |
|---|---|---|
| Das letzte Spiel endet | | 12.03.2027 |
| Schritt 1: Laufen die Abläufe noch? | 3 Wochen nach dem Ende | 02.04.2027 |
| Fotos und Videos sind zum letzten Mal zu sehen | 30 Tage nach dem Ende | 11.04.2027 |
| GitHub löscht sie | in der Nacht danach | 12.04.2027 |
| Schritte 2 bis 4 | frühestens 3 Tage nach der Frist | ab 14.04.2027 |

**„Pro“ muss mindestens bleiben, bis Schritt 2 erledigt ist,** im Beispiel also bis zum 14.04.2027. Spätestens am Tag vor der dritten Abbuchung kündigen; gebucht am 04.03.2027, wäre das der 03.05.2027. Den genauen Tag zeigt Supabase → Organisation `SCPP` → „Billing“.

1. **Drei Wochen nach dem Ende nachsehen, ob die Abläufe noch laufen.** GitHub schaltet sie ab, wenn 60 Tage lang nichts am Repo geändert wurde, im Beispiel also, wenn die letzte Änderung vor dem 11.02.2027 lag.
   - https://github.com/sebivtt/bingo/actions öffnen und links „Fotos und Videos löschen“ antippen (auf dem iPhone in der Auswahl der Abläufe über der Liste).
   - **Zu sehen sein sollte:** Der oberste Lauf ist von heute und grün.
   - **Wenn nicht:** Steht dort der Knopf „Enable workflow“, hat GitHub den Ablauf abgeschaltet. Den Knopf antippen, dann „Run workflow“ → „Run workflow“. Nach etwa einer Minute ist der neue Lauf grün. Ist er rot: „Wenn etwas schiefgeht“, Punkt „Nächtliches Löschen gescheitert“.
   - Dasselbe für „Erinnerungsmails prüfen“ und „Sicherung prüfen“.
   - https://github.com/sebivtt/bingo/commits/main öffnen; ganz oben steht der Tag der letzten Änderung. Liegt er mehr als 60 Tage vor der Nacht, in der GitHub löscht (im Beispiel vor dem 11.02.2027), schaltet GitHub die Abläufe noch vorher ab. Dann am letzten Tag der Fotos und Videos (im Beispiel am 11.04.2027) diesen Schritt wiederholen.
2. **Drei Tage nach der Frist nachsehen, ob alles gelöscht ist.**
   - Auf derselben Seite bei „Fotos und Videos löschen“. **Zu sehen sein sollte:** Jede Nacht seit der Frist hat einen grünen Lauf.
   - https://supabase.com/dashboard → Projekt `bingo` → „SQL Editor“, diese Zeile einfügen und „Run“ antippen. Sie zählt nur und ändert nichts:

     ```sql
     select count(*) from storage.objects where bucket_id in ('evidence', 'evidence-videos');
     ```

     **Zu sehen sein sollte:** `0`.
   - **Wenn nicht:** Nachsehen, ob wirklich alle Spiele seit mehr als 30 Tagen vorbei sind:

     ```sql
     select max(public.evidence_last_day(g)) as letzter_tag, count(*) filter (where g.started_at is not null and public.evidence_last_day(g) is null) as laufen_noch from public.games g;
     ```

     `letzter_tag` ist der Tag, an dem zum letzten Mal etwas zu sehen ist, `laufen_noch` die Zahl der Spiele ohne Ende. Ist `laufen_noch` nicht 0, der KI Bescheid geben. Liegt der letzte Tag in der Zukunft, so lange warten und Schritt 2 wiederholen. Sonst bei GitHub „Fotos und Videos löschen“ → falls dort „Enable workflow“ steht, zuerst das → „Run workflow“ → „Run workflow“ und danach noch einmal zählen. Bleibt etwas übrig, der KI Bescheid geben, unter „Storage“ nichts von Hand löschen und mit den nächsten Schritten warten.
3. **Die drei nächtlichen Abläufe ausschalten,** sonst meldet GitHub jede Nacht einen Fehler, sobald die Datenbank schläft: https://github.com/sebivtt/bingo/actions → „Fotos und Videos löschen“ → „…“ → „Disable workflow“. Ebenso „Erinnerungsmails prüfen“ und „Sicherung prüfen“.
   - **Zu sehen sein sollte:** Bei allen dreien steht jetzt „Enable workflow“.
   - **Wenn nicht:** Die Seite neu laden. Fehlt „…“, in Safari „aA“ → „Desktop-Website anfordern“.
4. **„Pro“ kündigen:** https://supabase.com/dashboard → Organisation `SCPP` (nie `SCPP Test`) → „Billing“ → „Change subscription plan“ → „Free“. Es gilt sofort. Für die nicht genutzten Tage gibt es ein Guthaben bei Supabase, kein Geld zurück.
   - **Zu sehen sein sollte:** Unter „Billing“ steht „Free“.
   - **Wenn nicht:** Meldet Supabase, dass zu viel gespeichert ist, zurück zu Schritt 2. Der Wert unter „Usage“ zählt dabei nicht: Er ist ein Durchschnitt und sinkt nur langsam.

Danach ist nichts mehr zu tun. Benutzt niemand die App, schläft die Datenbank nach etwa einer Woche ein; die App zeigt dann nur noch eine Fehlermeldung. Steht das Projekt `bingo` nach ein paar Wochen als „Paused“ auf https://supabase.com/dashboard, das Datum ins Issue #200 schreiben: Ab da zählt die Frist zum Wecken. Ist es nicht „Paused“, schadet das nicht; vermutlich halten es die eigenen nächtlichen Aufgaben der Datenbank wach (nicht ausprobiert).

Bittet jemand in dieser Zeit um Löschung: das Projekt wecken („Eingeschlafenes Supabase-Projekt wecken“), „Konto auf Wunsch löschen“, danach schläft es von selbst wieder ein.

## Vor dem nächsten Winter: Bingo wecken

**Spätestens zehn Monate nach dem Einschlafen,** im Beispiel oben bis Mitte Februar 2028, besser schon im November 2027. Nach einem Jahr geht es nicht mehr (Abschnitt „Eingeschlafenes Supabase-Projekt wecken“), und alle Konten und Spielstände wären für die App verloren. Das gilt auch, wenn im nächsten Winter niemand spielt: Dann wecken und gleich wieder einschlafen lassen, damit beginnt das Jahr neu.

1. **Datenbank wecken:** beide Projekte, `bingo` und `bingo-test`, nach „Eingeschlafenes Supabase-Projekt wecken“, Schritt 1 und 2. **Zu sehen sein sollte:** Beide sind „Healthy“, und https://bingo.scpisteundprosecco.de zeigt nach dem Anmelden die alten Spiele. **Wenn nicht:** einige Minuten warten, dann der KI Bescheid geben.
2. **Die drei nächtlichen Abläufe einschalten:** https://github.com/sebivtt/bingo/actions → „Fotos und Videos löschen“ → „Enable workflow“, dann „Run workflow“ → „Run workflow“. **Zu sehen sein sollte:** Nach etwa einer Minute ist der Lauf grün. **Wenn nicht:** „Wenn etwas schiefgeht“, Punkt „Nächtliches Löschen gescheitert“. Am nächsten Tag ebenso „Erinnerungsmails prüfen“ und „Sicherung prüfen“, nicht früher: Sie sehen nach, was die Datenbank in der Nacht und mittags selbst getan hat.
3. **Die KI den Stand prüfen lassen:** Ihr sagen: „Bingo ist wieder wach. Bring die Pakete auf den neuesten Stand und prüfe, ob Anmelden, Fotos und Mitteilungen noch gehen.“ Nach Monaten gibt es meist neue Sicherheitslücken in Paketen, und die Prüfungen sind deshalb rot.
4. **„Pro“ buchen** nach „Bezahlte Stufe im Urlaubsmonat“, erst kurz vor dem Urlaub; die Tage dort gelten für 2027 und sind dann neu auszurechnen.

## Generalprobe

Prüfliste für die Probe (Termin: #68), mit der echten App https://bingo.scpisteundprosecco.de und den eigenen Handys. Vorher kopiert die KI die Liste als Kommentar in #68; dort lässt sie sich antippen. Je Punkt „geht“, „geht nicht“ oder „nicht geprüft“ dazuschreiben, ohne Namen, Mail-Adressen und Fotos der Teilnehmenden. Punkte mit einer Issue-Nummer gibt es erst, wenn dieses Issue umgesetzt ist.

Gebraucht werden Sebastian und mindestens zwei weitere Personen, möglichst mit verschieden alten iPhones und einem Android-Handy.

**Schon acht Tage vorher: acht Tage ohne Besuch** (eine Person, iPhone)

- [ ] In Safari anmelden, dann Bingo acht Tage lang nicht in Safari öffnen und keinen Einladungslink antippen; bei der Probe macht diese Person nur in der App auf dem Home-Bildschirm mit. Safari dabei jeden Tag für andere Seiten benutzen, sonst zählt der Versuch nicht. Am Tag der Probe in Safari öffnen: Ist sie noch angemeldet?

**Anmelden und beitreten** (alle, jedes Handy; die Person mit den acht Tagen nur auf dem Home-Bildschirm)

- [ ] Anmelde-Mail kommt innerhalb einer Minute an und liegt nicht im Spam- oder Werbeordner: einmal iCloud, einmal Gmail, einmal GMX, einmal web.de. Fehlt ein Anbieter in der Runde, „nicht geprüft“.
- [ ] Sebastian schickt den Einladungslink per WhatsApp. Antippen: In welchem Browser öffnet er sich (Safari, Chrome, in WhatsApp selbst)? Klappt das Beitreten dort?
- [ ] App auf den Home-Bildschirm legen (Abschnitt „Die App auf dem iPhone“, Hinweis in der App mit #73), von dort starten und mit dem Code aus der Mail anmelden.
- [ ] Eine Person tritt erst dort bei, durch Eintippen des Einladungscodes.

**Ein Spiel bis zum Ende** (alle; Sebastian legt ein 3×3-Spiel mit Enddatum am nächsten Tag an, mit Feldern für jeden Nachweis)

- [ ] Ein Feld ohne Nachweis abhaken; es ist sofort erledigt.
- [ ] Um Bestätigung bitten; eine andere Person sieht die Anfrage und bestätigt.
- [ ] Ein Foto aufnehmen und eines aus der Mediathek wählen; beide sind im Verlauf bei den anderen zu sehen (#9).
- [ ] Ein Video in der App aufnehmen und eines aus der Mediathek wählen; beide laufen bei den anderen mit Ton (#10).
- [ ] Bei einem Feld mit Foto oder Bestätigung erst um Bestätigung bitten, dann doch ein Foto hinzufügen: Es ist sofort erledigt, und die Anfrage ist bei den anderen weg (#50).
- [ ] Im Verlauf ein fremdes Foto und ein fremdes Video öffnen und „Sichern“ tippen: Das Menü des iPhones öffnet sich, und nach „Bild sichern“ bzw. „Video sichern“ liegen beide in der Mediathek. Dann „Meine Fotos und Videos sichern“ → „Paket 1 sichern“ (#42).
- [ ] Eine volle Reihe schaffen: Das Bingo erscheint bei allen, der Gewinner stimmt.
- [ ] Am Tag nach dem Enddatum nach 12:00 Uhr: Das Spiel ist beendet, die Rangliste endgültig und bei allen gleich.
- [ ] Am selben Tag bis etwa 12:15 Uhr: Alle bekommen die Mail „… ist vorbei“ mit dem richtigen Gewinner, nicht im Spam-Ordner. „Zum Spiel“ öffnet das Spiel, wenn nötig nach der Anmeldung (#115). Die Fotos und Videos der Probe erst danach entfernen.

**Mitteilungen** (zwei Personen mit iPhone, vor dem Start des Spiels; #117)

- [ ] In der App vom Home-Bildschirm im Spiel oben rechts auf das Zahnrad, dann „Mitteilungen einschalten“ → „Erlauben“. App schließen, Bildschirm sperren. Sebastian startet das Spiel: Beide bekommen die Mitteilung, Sebastian nicht. Ein Tipp öffnet das Spiel, einmal bei geschlossener und einmal bei offener App.
- [ ] Eine Person meldet sich ab; Sebastian startet ein zweites Spiel mit beiden: Nur die andere bekommt die Mitteilung. Danach meldet sie sich wieder an und schaltet im Spiel hinter dem Zahnrad neu ein.
- [ ] Eine Person bittet um Bestätigung und nennt die andere als Zeugen: Nur die bekommt „… bittet um Bestätigung: … · Du warst dabei“. Ein Tipp öffnet das Spiel mit der aufgeklappten Anfrage (#118, #135).
- [ ] Noch eine Anfrage, und sie zurückziehen, bevor die andere Person auf die Mitteilung tippt: Beim Tipp steht dort „Die Anfrage wurde zurückgezogen.“ (#118).
- [ ] Eine Person schafft das erste Bingo: Alle anderen bekommen „… hat das erste Bingo!“. Die nächste schafft ihres: „… hat ein Bingo!“ (#118, #139). Kommt stattdessen „… hat gewonnen!“, läuft bei Supabase noch das alte Programm: Abschnitt „Mitteilungen aufs Handy“, „Ändert sich das Programm“.

**Ohne Netz** (zwei Personen, während das Spiel läuft)

- [ ] Die App mit Netz vom Home-Bildschirm öffnen und kurz warten. Dann ganz schließen, Flugmodus einschalten und wieder öffnen: Sie zeigt den letzten Stand mit „Ohne Netz · Stand von …“; statt Fotos und Videos steht „Ohne Netz nicht verfügbar“ (#40).
- [ ] Flugmodus aus, App offen lassen: Nach spätestens etwa 20 Sekunden verschwindet der Hinweis, und der Stand ist neu (#40).
- [ ] Im Flugmodus ein Feld abhaken, ein Foto hinzufügen und ein Video aufnehmen: Oben steht „3 Einträge warten auf Netz“. App ganz schließen, Flugmodus aus, App öffnen: „Alles gesendet.“ erscheint, und alles kommt bei den anderen an (#41).
- [ ] Im Flugmodus ein Foto hinzufügen und inzwischen dasselbe Feld auf einem zweiten Gerät mit demselben Konto erledigen. Flugmodus aus: „… war schon erledigt.“ erscheint; „In Fotos sichern“ öffnet das Menü des iPhones, und mit „Bild sichern“ liegt das Foto in der Mediathek (#41).
- [ ] Mit schwachem Netz (z. B. Tiefgarage, Keller, Aufzug) ein Feld abhaken: Es klappt, oder eine verständliche Meldung erscheint; nichts ist doppelt oder verschwunden.

**Bedienung** (je Punkt eine Person)

- [ ] Autokorrektur und Wortvorschläge eingeschaltet: einen Namen und eine Aufgabe eintippen. Gespeichert wird, was zu sehen war.
- [ ] iPhone → „Einstellungen“ → „Anzeige & Helligkeit“ → „Textgröße“ ganz groß: Alles ist lesbar, alle Knöpfe sind erreichbar.
- [ ] VoiceOver (liest den Bildschirm vor; an und aus mit „Siri, VoiceOver einschalten“ bzw. „ausschalten“): ein Feld finden und abhaken.
- [ ] iPhone mit Notch oder Dynamic Island (Aussparung oben im Bildschirm), App vom Home-Bildschirm: ein Feld antippen. Nichts im Fenster des Felds liegt unter der Aussparung, es lässt sich schließen.

**Vorbereitung auf den Notfall** (Sebastian, iPhone)

- [ ] In Safari bei GitHub, Supabase, Cloudflare und Resend anmelden. Passwörter und zweiter Faktor (z. B. Code-App) funktionieren ohne den Mac.
- [ ] Bei GitHub einen Lauf unter „Actions“ und bei Supabase „Usage“ der Organisation `SCPP` finden. Bei einem übernommenen Pull Request ganz unten den Knopf „Revert“ finden, aber nicht antippen.
- [ ] Diese Seite auf dem iPhone sichern, falls GitHub gestört ist: https://github.com/sebivtt/bingo/blob/main/docs/betrieb.md in Safari öffnen → Teilen → „Drucken“ → noch einmal Teilen → „In Dateien sichern“.
- [ ] Mac für den Urlaub einpacken, oder ausprobieren, ob die KI über die Claude-App auf dem iPhone an Bingo arbeiten kann.

**Sicherung** (Sebastian, #116)

- [ ] Bei Cloudflare im Speicher `bingo-sicherung` liegt für jede der letzten Nächte eine Datei, und keine ist älter als 30 Tage. Läuft die Sicherung noch keine 30 Tage: „nicht geprüft“, und Anfang des Urlaubs noch einmal nachsehen.

**Danach** (Sebastian)

- [ ] Alle Fotos und Videos der Probe in der App einzeln entfernen (#9, #10).
- [ ] Jeden Punkt mit „geht nicht“ als Fehler melden; die KI legt die Issues an.

## Konto auf Wunsch löschen

Bis es das Löschen in der App gibt (#27), löscht Sebastian ein Konto von Hand, wenn jemand darum bittet (Issue #3, F5):

1. https://supabase.com/dashboard → Projekt `bingo` → „Authentication“ → „Users“.
2. Oben im Suchfeld die Mail-Adresse der Person eingeben.
3. In ihrer Zeile „…“ → „Delete user“ → bestätigen.
4. Am selben Tag die Fotos und Videos löschen; Supabase löscht sie nicht mit dem Konto. Das macht die App: Bingo öffnen, angemeldet mit dem eigenen Konto, und warten, bis „Meine Spiele“ zu sehen ist. Ist schon ein Spiel offen, einmal „Zurück“. Hat inzwischen jemand anderes die App geöffnet, ist es schon erledigt.
5. Nachsehen, ob etwas übrig ist: In Supabase im Projekt `bingo` auf „SQL Editor“, diese Zeile einfügen und „Run“ tippen. Sie zählt nur und ändert nichts:

   ```sql
   select count(*) from storage.objects where bucket_id in ('evidence', 'evidence-videos') and public.is_abandoned_evidence(public.evidence_ids(name));
   ```

   Steht dort **0**, ist nichts übrig. Steht dort eine andere Zahl: eine Minute warten, die App ganz schließen, neu öffnen und noch einmal nachsehen. Das lässt sich beliebig oft wiederholen; je Öffnen gehen höchstens 1000 Dateien. Bleibt die Zahl nach drei Versuchen gleich: der KI Bescheid geben und nichts unter „Storage“ von Hand löschen.

Damit sind Mail-Adresse, Anmeldungen auf allen Geräten und der Anzeigename gelöscht, außerdem die Teilnahme an fremden Spielen, Einträge unter „Entfernt“ (#37), der Zeitpunkt des letzten Besuchs (#8), die Zustelladressen und Schalter für Mitteilungen (#117) und **alle Spiele, die die Person angelegt hat, samt ihren Aufgaben, auch für ihre Mitspieler** (#32, #33). Felder, die sie anderen bestätigt hat, bleiben erledigt, dort steht dann nur „Bestätigt“; Gründe, mit denen sie abgelehnt hat, bleiben ohne ihren Namen stehen, bis neu gefragt wird (#8). Aus dem Speicher verschwinden ihre eigenen Fotos (#9) und Videos samt Vorschaubildern (#10) in allen Spielen und alle Fotos und Videos aller Mitspieler in den Spielen, die sie angelegt hat. In den nächtlichen Sicherungen steht das Konto noch höchstens 30 Tage; dann ist auch die letzte davon gelöscht (#116).

## Wenn etwas schiefgeht

- **Nächtliches Löschen gescheitert** (GitHub weist dir das Issue „Nächtliches Löschen der Fotos und Videos gescheitert“ zu): Einmalig ist das harmlos, die nächste Nacht holt es nach. Kommt am nächsten Morgen ein Kommentar dazu, zuerst nachsehen, ob das Projekt `bingo` schläft (oben). Sonst den Link im Issue öffnen → „Re-run jobs“; bleibt es rot, der KI den Link geben. Ist ein späterer Lauf grün, das Issue schließen. Unter „Storage“ nichts von Hand löschen.
- **Erinnerungsmails nicht verschickt** (GitHub weist dir das Issue „Erinnerungsmails nicht verschickt“ zu): Der nächste Lauf holt nach, was fehlt, bis zum Tag vor dem Löschen. Den Link im Issue öffnen und die rote Zeile lesen:
  - „Es gab noch keinen Lauf“ oder „danach ist einer ausgefallen“: Schritt E ist nicht oder nicht ganz erledigt; dort mit Nr. 5 ausprobieren.
  - „nicht alle Mails“: Supabase → Projekt `bingo` → „Edge Functions“ → `send-reminders` → „Logs“. „RESEND_API_KEY fehlt“ oder „invalid_api_key“: Schritt E1 und E4 wiederholen. „429 …“: Die Menge bei Resend ist erreicht, am nächsten Tag geht es weiter.
  - „Die Datenbank antwortet nicht“: meist schläft das Projekt (oben).

  Sonst der KI den Link geben. Ist ein späterer Lauf grün, das Issue schließen.
- **Nächtliche Sicherung ausgefallen** (GitHub weist dir das Issue „Nächtliche Sicherung ausgefallen“ zu): Frühere Sicherungen sind noch da. Den Link im Issue öffnen und die rote Zeile lesen:
  - „Es gab noch keinen Lauf“: Schritt F ist nicht oder nicht ganz erledigt; dort mit Nr. 11 ausprobieren.
  - „danach ist eine ausgefallen“: Die Datenbank hat das Programm nicht erreicht, oder es wurde abgebrochen. Schritt F11 wiederholen.
  - „gescheitert“: Supabase → Projekt `bingo` → „Edge Functions“ → `create-backup` → „Logs“. „Die Angabe … fehlt“ oder „ist kein…“: Schritt F8 prüfen. „Ablage … (403)“: meist eine von zwei Ursachen, siehe nächster Punkt. „Ablage … (401)“: dort gleich Nr. 2. „Ablage … (404)“: Name des Speichers oder Konto falsch, oder er ist nicht auf die EU festgelegt (Schritt F4). „Ablage … (keine Antwort)“ oder eine Zahl ab 500: Störung bei Cloudflare, https://www.cloudflarestatus.com. Steht dort etwas anderes: den Text der KI geben.
  - „Ablage … (403)“, zuerst den Namen prüfen, dann den Schlüssel:
    1. **Der Name in `R2_BUCKET` stimmt nicht mit dem Namen des Speichers überein.** Wie der Speicher heißt, steht bei Cloudflare in der Liste unter „R2 Object Storage“ → „Overview“. Was eingetragen ist, zeigt Supabase nicht an. Deshalb den Namen von dort kopieren und unter „Edge Functions“ → „Secrets“ bei `R2_BUCKET` neu speichern. Dann Schritt F11; steht dort `true`, ist es behoben.
    2. **Der Schlüssel ist falsch oder abgelaufen.** Bei Cloudflare „R2 Object Storage“ → „Overview“ → bei „API Tokens“ „Manage“: Der Schlüssel muss in der Liste stehen, darf nicht abgelaufen sein und muss für genau diesen Speicher gelten, mit „Object Read & Write“. Ob er bei Supabase richtig eingetragen ist, lässt sich nicht nachsehen. Stimmt in der Liste etwas nicht oder hat Nr. 1 nicht geholfen: erst den bisherigen Schlüssel für diesen Speicher in der Liste löschen (der neue heißt genauso, danach wären sie leicht zu verwechseln), dann Schritt F6 und F8 wiederholen.
  - „Die Datenbank antwortet nicht“: meist schläft das Projekt (oben).

  Danach mit Schritt F11 gleich eine neue Sicherung anlegen, nicht erst in der nächsten Nacht. Hilft das nicht, der KI den Link geben, nie eine Sicherung. Ist ein späterer Lauf grün, das Issue schließen.
- **Mitteilungen kommen nicht an** (#117): Das Spiel selbst ist davon nie betroffen.
  - Nur bei einer Person: In der App vom Home-Bildschirm im Spiel oben rechts auf das Zahnrad tippen und nachsehen, was unter „Meine Mitteilungen“ steht, und ob der passende Schalter an ist („Bestätigungsanfragen“, „Bingos“, „Spielstart“). Auf dem iPhone außerdem „Einstellungen“ → „Mitteilungen“ → „Pisten-Bingo“ und den Fokus („Nicht stören“) prüfen. Der Ersteller bekommt zu seinem eigenen Start nie eine, niemand eine zu seinem eigenen Bingo, und eine Anfrage mit Zeugen geht nur an ihn.
  - Bei allen gar nichts, und in den „Logs“ steht „take_notifications nicht ausgeführt (404)“: Das neue Programm ist eingesetzt, bevor der Pull Request zu #118 übernommen ist. Übernehmen; danach geht es von selbst.
  - Nur der Spielstart kommt an, Anfragen und Bingos bei niemandem: Bei Supabase läuft noch das Programm aus #117; Abschnitt „Mitteilungen aufs Handy“, „Ändert sich das Programm“ (#118).
  - Bei allen: Supabase → Projekt → „Edge Functions“ → `send-notifications` → „Logs“. Steht dort nichts: Schritt G3 bis G5 prüfen (Name, `KENNUNG`, Schalter, dasselbe Geheimnis an beiden Stellen; „401“ unter „Invocations“ heißt, dass es nicht dasselbe ist). „VAPID_KEY fehlt“ oder „unbrauchbar“: Schritt G5. „403 …“ oder „400 VapidPkHashMismatch“: Öffentlicher und geheimer Schlüssel gehören nicht zusammen; Schritt G2, G4 und G5 neu machen, danach schaltet jeder neu ein. „keine Antwort“ oder eine Zahl ab 500: Störung bei Apple. Sonst den Text der KI geben.
- **Vorschau scheitert bei „Vorschau-Adresse prüfen“:** Meist sind beim Worker die Vorschau-Adressen ausgeschaltet. Cloudflare → „Workers und Pages“ → `bingo` → „Einstellungen“ → „Domains und Routen“ → „Vorschau-URLs“ einschalten, dann den Lauf neu starten.
- **Vorschau oder Veröffentlichen scheitert beim Datenbankschritt:** meist schläft das Projekt (oben). Steht in der Meldung etwas von unbekannten Migrationen, hat ein nicht übernommener Pull Request die Testdatenbank verändert. Dann schreibt die KI eine SQL-Anweisung, die diese Änderung zurücknimmt, und Sebastian führt sie in Supabase im Projekt `bingo-test` unter „SQL Editor“ aus (nie in `bingo`).
- **Vorschau oder Veröffentlichen scheitert beim Datenbankschritt mit „Found local migration files to be inserted before the last migration on remote database“** (lokal nachgestellt, #63): Zwei Pull Requests mit Datenbankänderungen sind in anderer Reihenfolge übernommen worden, als sie angelegt wurden. An der Datenbank ist nichts geändert, die bisherige App läuft weiter. Neu starten hilft nicht. Der KI den Link geben: Sie benennt die genannte Datei in einem neuen Pull Request so um, dass sie hinter der letzten steht; das ist erlaubt, weil die echte Datenbank sie noch nicht kennt. Kennt die Testdatenbank sie schon unter dem alten Namen, gilt zusätzlich der Punkt darüber. Den Zusatz `--include-all`, den die Meldung vorschlägt, nicht einbauen: Er spielte auch künftig Änderungen in falscher Reihenfolge still ein.
- **Ein Lauf bricht mit „exceeded the maximum execution time“ ab:** Er hing und wurde nach seiner Zeitgrenze beendet (#63). Einmal neu starten. War es „Veröffentlichen“, danach nachsehen, dass der neue Lauf grün ist; bleibt er rot, der KI den Link geben.
- **Vorschau scheitert bei „Sicherheitsregeln an der Vorschau-Adresse prüfen“:** Die Regeln aus `public/_headers` kommen nicht an. Der KI den Link geben.
- **Regel für Migrationen:** Eine Migration, die schon in einem Pull Request hochgeladen wurde, wird nicht mehr geändert, auch nicht im selben Pull Request; Korrekturen kommen als neue Migration dazu. Sonst hat die Testdatenbank den alten Stand, weil sie die Migration schon kennt, und die Vorschau zeigt etwas anderes als später die echte App.
- **Anmelde-Mail kommt nicht an:** Bei Resend unter „Emails“ nachsehen. Fehlt die Mail dort, kam sie nie bei Resend an. Meist ist dann eine Grenze erreicht (Abschnitt „Mailversand: Grenzen und Einstellungen“): bei Supabase die Mails pro Stunde (die App zeigt „Gerade melden sich viele gleichzeitig an …“; warten oder die Stundengrenze erhöhen, höchstens auf 100) oder eine Mail je Person und Minute (warten), bei Resend 100 Mails am Tag (dann geht es am nächsten Tag weiter). Erst wenn keine Grenze erreicht sein kann: Schlüssel und Einstellungen aus Schritt D6 prüfen; ist der Schlüssel gelöscht oder falsch, bei Resend einen neuen anlegen und eintragen. Steht sie dort als „Bounced“ oder „Complained“, die Adresse prüfen; liegt sie im Spam, bei Cloudflare die Einträge aus Schritt D3 mit Resend vergleichen („Domains“ → `scpisteundprosecco.de`, alle grün?).
- **Veröffentlichen scheitert bei „Ist das noch der neueste Stand von main?“:** GitHub konnte kurz nicht nachsehen, welcher Stand der neueste ist. Es wurde nichts verändert, die bisherige App läuft weiter. Den Lauf neu starten („Actions“ → Lauf → „Re-run jobs“); hilft das nicht, Issue anlegen. Endet der Schritt dagegen grün mit dem Hinweis „Übersprungen“, ist `main` schon weiter, und dessen eigener Lauf veröffentlicht, sobald seine Prüfungen grün sind (#62).
- **Veröffentlichen scheitert nach dem Datenbankschritt:** Die echte Datenbank ist schon neu, die App noch alt. Deshalb muss jede Datenbankänderung auch mit der bisherigen App funktionieren. Den Lauf neu starten; hilft das nicht, Issue anlegen.
- **Niemand kann sich mehr anmelden, und bei Supabase steht unter „Logs“ → „Auth“ ein Fehler mit `users_discard_password` oder `discard_password`:** Dann verträgt sich die Regel, die Passwörter verwirft (#56), nicht mehr mit einer neuen Fassung von Supabase. Im betroffenen Projekt unter „SQL Editor“ `drop trigger users_discard_password on auth.users;` ausführen; danach geht das Anmelden wieder. Sofort ein Issue anlegen, denn bis zur Reparatur fehlt dieser Schutz.
- **Niemand kann sich mehr anmelden, und bei Supabase steht unter „Logs“ → „Auth“ ein Fehler mit `users_reject_email_change` oder `reject_email_change`:** Dann verträgt sich die Regel, die das Ändern der Mail-Adresse ablehnt (#92), nicht mehr mit einer neuen Fassung von Supabase. Im betroffenen Projekt unter „SQL Editor“ `drop trigger users_reject_email_change on auth.users;` ausführen; danach geht das Anmelden wieder. Sofort ein Issue anlegen, denn bis zur Reparatur fehlt dieser Schutz. Einzelne solche Fehler, während das Anmelden geht, sind kein Grund dafür: Dann hat jemand an der App vorbei versucht, eine Adresse zu ändern, und die Regel hat es abgelehnt.
- **Niemand kann sich mehr anmelden, und bei Supabase steht unter „Logs“ → „Auth“ ein Fehler mit `users_reject_phone_insert`, `users_reject_phone_update` oder `reject_phone`:** Dann verträgt sich die Regel, die Telefonnummern ablehnt (#96), nicht mehr mit einer neuen Fassung von Supabase. Im betroffenen Projekt unter „SQL Editor“ `drop trigger users_reject_phone_insert on auth.users; drop trigger users_reject_phone_update on auth.users;` ausführen; danach geht das Anmelden wieder. Sofort ein Issue anlegen, denn bis zur Reparatur fehlt dieser Schutz. Einzelne solche Fehler, während das Anmelden geht, sind kein Grund dafür: Dann hat jemand an der App vorbei versucht, eine Nummer einzutragen, und die Regel hat es abgelehnt.
