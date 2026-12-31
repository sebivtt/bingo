"""Prüfschritt vor jedem Bash-Befehl in Claude Code (übernommen aus `sebivtt/dpv-participant-management`, `CLAUDE.md`, „Was die KI nie allein entscheidet oder tut“).

Claude Code ruft diese Datei vor jedem Bash-Befehl auf (`.claude/settings.json`, Hook `PreToolUse`)
und übergibt den Befehl als JSON auf der Standardeingabe. Exit 2 weist den Befehl ab; Claude Code
führt ihn dann nicht aus und zeigt der KI die Meldung. Exit 0 lässt ihn durch.

Abgewiesen wird, was allein Sebastian tut: Pull Request übernehmen, auf `main` oder mit Force
hochladen, `.env` lesen, Sicherungen in `lokal/sicherungen` lesen, Schutzregeln und Einstellungen
eines Repos auf GitHub ändern; ansehen darf die KI diese Regeln. Geprüft wird nach Wirkung, nicht nach Wortlaut:
Die Befehlskette wird in ihre Teile zerlegt, und je Teil zählt, was Git oder `gh` tatsächlich tun
würden. `git push origin feature/main-menu` geht also durch, `git push origin HEAD:refs/heads/main`
nicht. Das ist ein Schutz vor Versehen und Gewohnheit, keiner gegen absichtliches Verschleiern
(Skript, Variable): Solche Befehle kann der Prüfschritt nicht sehen.

Bei `.env` gilt eine Erlaubtliste: Ein Befehl, der `.env` als Datei nennt, geht nur durch,
wenn er nachsieht, ob die Datei da ist, `git check-ignore` aufruft oder `.env` aus der Vorlage
anlegt; `.env` nur als Text oder als Suchmuster in Anführungszeichen nennt sie nicht.

Für die Sicherungen in `lokal/sicherungen` gilt ebenso eine Erlaubtliste: Anlegen, Zurückspielen,
Einpacken und Löschen nach `docs/betrieb.md` und Nachsehen, ob eine Datei da ist. Eine Kopie
außerhalb des Ordners, etwa in „Downloads“, erkennt der Prüfschritt nicht.

Was sich nicht sicher zerlegen lässt (offenes Anführungszeichen, Ziel aus `$(…)` oder Variable,
Inhalt aus einer Datei) und `git`, `gh`, `.env` oder die Sicherungen betrifft, wird abgewiesen. Scheitert der
Prüfschritt selbst, macht `|| exit 2` im Befehl in `.claude/settings.json` daraus eine Abweisung,
auch bei Fehlern, die Python vor `main()` meldet (Syntaxfehler, fehlende Datei, kein `python3`).
Nur Python-Standardbibliothek, damit der Prüfschritt ohne eingerichtete Umgebung läuft.
"""

import fnmatch
import json
import os
import re
import subprocess
import sys

MESSAGE = "Gesperrt nach CLAUDE.md, ‚Was die KI nie allein entscheidet oder tut‘. Sebastian führt das selbst aus."
NAME_TARGET = "Mit ausdrücklichem Ziel geht es weiter: git push origin <zweig>."
NAME_BRANCH = "Mit ausdrücklichem Zweignamen geht es weiter: git push origin <zweig> (oder git push -u origin HEAD)."
SIMPLE = (
    "Mit einer einfachen Schreibweise geht es weiter: keine offenen Anführungszeichen, "
    "längere Texte als Datei (etwa --body-file oder -F body=@datei.md)."
)
INLINE = "Mit Feldern im Befehl geht es weiter, etwa -f 'labels[]=bug' oder -f query='…'; Texte weiter mit -F body=@datei.md."
ENV = (
    "Ohne den Inhalt zu lesen geht es weiter: nachsehen, ob die Datei da ist (ls .env, test -f .env, "
    "[ -f .env ], stat .env, git check-ignore .env), oder .env aus der Vorlage anlegen "
    "(cp .env.example .env, auch in einem anderen Ordner)."
)
BACKUP = (
    "Ohne den Inhalt zu lesen geht es weiter, vom Ordner des Projekts aus: npm run db:backup, npm run db:restore -- <datei>, "
    "test -f, mkdir, gzip <datei>, rm; test ohne | in derselben Zeile. Eine Suche durch das ganze Projekt geht mit "
    "--exclude-dir=lokal, ein Text, der den Ordner nur nennt, als Datei."
)
PROTECTED_BRANCH = "main"
PROJECT = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
BACKUP_FOLDER = os.path.join(PROJECT, "lokal", "sicherungen")
# Ohne Rücksicht auf Groß- und Kleinschreibung, wie der Mac Dateinamen liest.
BACKUP_MENTION = re.compile(r"(?<![\w.-])lokal/+(\./+)*sicherungen(?![\w.-])", re.IGNORECASE)
MENTIONS = re.compile(rf"\bgit\b|\bgh\b|\.env|(?i:{BACKUP_MENTION.pattern})")


class Blocked(Exception):
    """Ein Teil des Befehls ist gesperrt oder nicht sicher prüfbar; `hint` nennt eine erlaubte Schreibweise."""

    def __init__(self, reason, hint=None):
        super().__init__(reason)
        self.reason = reason
        self.hint = hint

    def text(self):
        """Meldung für Claude Code: Regel, Grund und, wo es einen gibt, der Hinweis."""
        message = f"{MESSAGE}\nGrund: {self.reason}."
        return message if self.hint is None else f"{message}\nHinweis: {self.hint}"


class Unparsable(Exception):
    """Der Befehl lässt sich nicht sicher in Teile zerlegen."""


# --- Zerlegen ---------------------------------------------------------------------------------

SEPARATORS = ("&&", "||", "|&", ";;", "&", "|", ";", "(", ")")
PIPES = ("|&", "|")
GLOB = "*?["


class Word(str):
    """Ein Wort nach dem Auflösen der Anführungszeichen.

    `pattern` ist das Muster, das die Shell daraus zu Dateinamen auflöst, oder None, wenn kein
    `*`, `?` oder `[` außerhalb von Anführungszeichen steht; Zeichen in Anführungszeichen stehen
    darin als `[*]`, `[?]`, `[[]`, wie fnmatch sie wörtlich liest.
    """

    pattern = None


class _Lexer:
    """Zerlegt einen Shell-Befehl in Teile (je Teil eine Wortliste), wie die Shell es täte.

    Anführungszeichen und `\\` werden aufgelöst. Der Inhalt von `$(…)` und `` `…` `` wird als
    eigene Teile mitgeprüft. Der Text von Heredocs (`<<EOF … EOF`) ist nur Text, damit etwa eine
    PR-Beschreibung, die `git push origin main` erwähnt, nicht sperrt; steht die Endmarke ohne
    Anführungszeichen, führt die Shell `$(…)` darin aber aus, deshalb wird das mitgeprüft.
    Das Ziel einer Umleitung (`> datei`, `2>&1`) kommt in einen eigenen Teil: Es ist kein
    Argument des Programms, wird aber weiter auf `.env` geprüft.
    `feeds` heißt: Irgendwo im Befehl geht eine Ausgabe an ein anderes Programm (`|`, `$(…)`,
    `` `…` ``, `<(…)`, `>(…)`).
    """

    def __init__(self, text, pos=0, in_substitution=False):
        self.text = text
        self.pos = pos
        self.in_substitution = in_substitution
        self.depth = 0
        self.segments = [[]]
        self.feeds = False
        self.word = None
        self.glob = ""
        self.has_glob = False
        self.heredocs = []
        self.nested_segments = []
        self.redirect_segments = []
        self.redirect_target = False

    def run(self):
        while self.pos < len(self.text):
            if self._step():
                self._end_word()
                return self._result()
        if self.in_substitution:
            raise Unparsable("$( ohne schließende Klammer")
        self._end_word()
        return self._result()

    def _result(self):
        return [segment for segment in self.segments + self.redirect_segments if segment]

    def _add(self, chars, quoted=False):
        self.word = (self.word or "") + chars
        if quoted:
            chars = re.sub(r"([*?[])", r"[\1]", chars)
        elif any(char in GLOB for char in chars):
            self.has_glob = True
        self.glob += chars

    def _drop_word(self):
        self.word, self.glob, self.has_glob = None, "", False

    def _end_word(self):
        if self.word is not None:
            word = Word(self.word)
            word.pattern = self.glob if self.has_glob else None
            if self.redirect_target:
                self.redirect_segments.append(["<umleitung>", word])
            else:
                self.segments[-1].append(word)
            self._drop_word()
            self.redirect_target = False

    def _new_segment(self):
        self._end_word()
        self.redirect_target = False
        self.segments.append([])

    def _add_nested(self, segments):
        """Teile aus `$(…)` und `` `…` ``: Ihre Ausgabe wird Teil eines anderen Befehls."""
        self.feeds = True
        self.nested_segments.extend(segments)

    def _step(self):
        """Verarbeitet ein Zeichen oder eine Zeichenfolge; True am Ende von `$(…)`."""
        text, pos = self.text, self.pos
        char = text[pos]
        if char == ")" and self.in_substitution and self.depth == 0:
            self.pos += 1
            return True
        if char in "\\'\"`$":
            self._quoted(char)
        elif char == "#" and self.word is None:
            end = text.find("\n", pos)
            self.pos = len(text) if end == -1 else end
        elif char in " \t":
            self._end_word()
            self.pos += 1
        elif char == "\n":
            self._new_segment()
            self.pos += 1
            self._read_heredocs()
        elif char in "<>":
            self._redirect()
        else:
            self._operator_or_char()
        return False

    def _quoted(self, char):
        text, pos = self.text, self.pos
        if char == "\\":
            following = text[pos + 1 : pos + 2]
            if following != "\n":
                self._add(following, quoted=True)
            self.pos += 2
        elif char == "'":
            end = text.find("'", pos + 1)
            if end == -1:
                raise Unparsable("offenes Anführungszeichen (')")
            self._add(text[pos + 1 : end], quoted=True)
            self.pos = end + 1
        elif char == '"':
            self._double_quoted()
        elif char == "`":
            self._backtick()
        elif text.startswith("$(", pos):
            self._substitution()
        else:
            self._add(char)
            self.pos += 1

    def _double_quoted(self):
        self.pos += 1
        self._add("", quoted=True)
        while self.pos < len(self.text):
            char = self.text[self.pos]
            if char == '"':
                self.pos += 1
                return
            if char == "\\" and self.text[self.pos + 1 : self.pos + 2] in ('"', "\\", "$", "`"):
                self._add(self.text[self.pos + 1], quoted=True)
                self.pos += 2
            elif self.text.startswith("$(", self.pos):
                self._substitution()
            elif char == "`":
                self._backtick()
            else:
                self._add(char, quoted=True)
                self.pos += 1
        raise Unparsable('offenes Anführungszeichen (")')

    def _substitution(self):
        start = self.pos
        inner = _Lexer(self.text, self.pos + 2, in_substitution=True)
        self._add_nested(inner.run() + inner.nested_segments)
        self.pos = inner.pos
        self._add(self.text[start : self.pos], quoted=True)

    def _backtick(self):
        end = self.text.find("`", self.pos + 1)
        if end == -1:
            raise Unparsable("offenes Anführungszeichen (`)")
        inner = _Lexer(self.text[self.pos + 1 : end])
        self._add_nested(inner.run() + inner.nested_segments)
        self._add(self.text[self.pos : end + 1], quoted=True)
        self.pos = end + 1

    def _redirect(self):
        text = self.text
        if text.startswith("<<", self.pos) and not text.startswith("<<<", self.pos):
            self._heredoc_start()
            return
        if self.word is not None and self.word.isdigit():
            self._drop_word()  # Nummer der Ausgabe wie in `2>&1`, kein Argument
        self._end_word()
        while self.pos < len(text) and text[self.pos] in "<>&|":
            self.pos += 1
        if text.startswith("(", self.pos):
            self.feeds = True  # Prozess-Ersetzung `<(…)`, `>(…)`
        while self.pos < len(text) and text[self.pos] in " \t":
            self.pos += 1
        self.redirect_target = True

    def _heredoc_start(self):
        self._end_word()
        self.pos += 2
        strip_tabs = self.text.startswith("-", self.pos)
        if strip_tabs:
            self.pos += 1
        while self.pos < len(self.text) and self.text[self.pos] in " \t":
            self.pos += 1
        match = re.match(r"'([^']*)'|\"([^\"]*)\"|([^\s;&|<>()]+)", self.text[self.pos :])
        if not match:
            raise Unparsable("Heredoc ohne Endmarke")
        delimiter = next(group for group in match.groups() if group is not None)
        self.heredocs.append((delimiter, strip_tabs, match.group(3) is None))
        self.pos += match.end()

    def _read_heredocs(self):
        """Überspringt die Zeilen der Heredocs, die in der vorigen Zeile begonnen haben."""
        for delimiter, strip_tabs, quoted in self.heredocs:
            body = []
            while self.pos < len(self.text):
                end = self.text.find("\n", self.pos)
                end = len(self.text) if end == -1 else end
                line = self.text[self.pos : end]
                self.pos = min(end + 1, len(self.text))
                if (line.lstrip("\t") if strip_tabs else line) == delimiter:
                    break
                body.append(line)
            if not quoted:
                self._scan_heredoc("\n".join(body))
        self.heredocs = []

    def _scan_heredoc(self, body):
        """Prüft `$(…)` und `` `…` `` im Text eines Heredocs; Anführungszeichen sind dort nur Text."""
        pos = 0
        while pos < len(body):
            if body[pos] == "\\":
                pos += 2
            elif body.startswith("$(", pos):
                inner = _Lexer(body, pos + 2, in_substitution=True)
                self._add_nested(inner.run() + inner.nested_segments)
                pos = inner.pos
            elif body[pos] == "`":
                end = body.find("`", pos + 1)
                if end == -1:
                    raise Unparsable("offenes Anführungszeichen (`) im Heredoc")
                inner = _Lexer(body[pos + 1 : end])
                self._add_nested(inner.run() + inner.nested_segments)
                pos = end + 1
            else:
                pos += 1

    def _operator_or_char(self):
        text = self.text
        if text.startswith("&>", self.pos):
            self._redirect()
            return
        for operator in SEPARATORS:
            if text.startswith(operator, self.pos):
                if operator == "(":
                    self.depth += 1
                elif operator == ")":
                    self.depth -= 1
                elif operator in PIPES:
                    self.feeds = True
                self._new_segment()
                self.pos += len(operator)
                return
        self._add(text[self.pos])
        self.pos += 1


def _lex(text):
    """Alle Teile eines Befehls, auch die aus `$(…)` und `` `…` ``, und ob eine Ausgabe weitergeht."""
    lexer = _Lexer(text)
    segments = lexer.run()
    return segments + lexer.nested_segments, lexer.feeds


# --- Prüfen -----------------------------------------------------------------------------------

ASSIGNMENT = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=")
PREFIXES = {"env", "command", "exec", "nohup", "time", "sudo", "{", "!", "if", "then", "elif", "else", "do", "while", "until"}
SHELLS = {"bash", "sh", "zsh", "dash"}


def check(command, cwd, feeds=False):
    """Prüft einen ganzen Bash-Befehl; wirft `Blocked`, wenn ein Teil gesperrt ist.

    `feeds` heißt: Der Befehl steht in einem anderen (`bash -c`, `eval`), dessen Ausgabe weitergeht.
    """
    try:
        segments, own_feeds = _lex(command)
    except Unparsable as error:
        if MENTIONS.search(command):
            raise Blocked(f"Befehl nicht sicher zerlegbar ({error})", SIMPLE) from error
        return
    if BACKUP_MENTION.search(command) and any(_reads_code(words) for words in segments):
        raise Blocked("Programmtext, der die Sicherungen nennt", BACKUP)
    for words in segments:
        cwd = _check_segment(words, cwd, feeds or own_feeds)


def _program(word):
    return word.rsplit("/", 1)[-1]


def _check_segment(words, cwd, feeds):
    """Prüft einen Teil der Befehlskette; gibt das Arbeitsverzeichnis für die folgenden Teile zurück."""
    command = _strip_prefixes(words)
    _check_env(words, command, cwd, feeds)
    _check_backups(words, command, cwd, feeds)
    if not command:
        return cwd
    program = _program(command[0])
    if program == "cd" and len(command) > 1:
        return os.path.join(cwd, os.path.expanduser(command[1]))
    if program in SHELLS or program == "eval":
        _check_shell(program, command, cwd, feeds)
    for index, word in enumerate(command[1:], start=1):
        if _program(word) in SHELLS:  # hinter `timeout 60` oder `xargs`
            _check_shell(_program(word), command[index:], cwd, feeds)
    # `git` und `gh` an jeder Stelle, damit Vorsätze wie `timeout 60`, `xargs` oder
    # `git submodule foreach` nichts verdecken.
    for index, word in enumerate(command):
        if _program(word) == "git":
            _check_git(command[index:], cwd)
        elif _program(word) == "gh":
            _check_gh(command[index:])
    return cwd


def _strip_prefixes(words):
    """Lässt Variablenzuweisungen und Vorsätze wie `env` oder `if` vor dem eigentlichen Programm weg."""
    index = 0
    while index < len(words) and (ASSIGNMENT.match(words[index]) or words[index] in PREFIXES):
        index += 1
        while words[index - 1] == "env" and index < len(words) and words[index].startswith("-"):
            index += 1
    return words[index:]


def _check_shell(program, words, cwd, feeds):
    if program == "eval":
        check(" ".join(words[1:]), cwd, feeds)
        return
    for index, word in enumerate(words[1:-1], start=1):
        if word.startswith("-") and not word.startswith("--") and "c" in word:
            check(words[index + 1], cwd, feeds)
            return


def _check_env(words, command, cwd, feeds):
    """`.env` als Datei im Befehl ist gesperrt, außer in den Fällen der Erlaubtliste.

    Geht im Befehl eine Ausgabe an ein anderes Programm (`feeds`), gilt nur noch das Anlegen aus
    der Vorlage: `cp` gibt den Inhalt nie aus, die anderen erlaubten Befehle aber den Namen.
    """
    named = [index for index, word in enumerate(words) if _names_env(word, words, index, cwd)]
    if not named:
        return
    offset = len(words) - len(command)
    positions = {index - offset for index in named}
    if min(positions) < 0:
        raise Blocked(".env lesen", ENV)
    if not (_is_template_copy(command, positions) or (not feeds and _env_allowed(command, positions))):
        raise Blocked(".env lesen", ENV)


def _names_env(word, words, index, cwd):
    """Ob ein Wort die Datei `.env` nennt; `--env-file .env` (uv, Docker) liest sie nur für das Programm."""
    if word.startswith("--env-file") or (index and words[index - 1] == "--env-file"):
        return False
    folder, _, name = word.rsplit("=", 1)[-1].rpartition("/")
    if name == ".env":
        # Ein Text mit Leerzeichen, etwa eine Commit-Nachricht, nennt die Datei nur, wenn es den
        # Ordner davor gibt; ein Pfad mit Leerzeichen bleibt so gesperrt, ebenso einer, dessen
        # Ordner erst die Shell einsetzt (`$HOME`, `$(…)`).
        text = any(char.isspace() for char in word) and not any(char in folder for char in "$`")
        return not text or os.path.isdir(os.path.join(cwd, os.path.expanduser(folder)))
    # Nur ein Muster außerhalb von Anführungszeichen löst die Shell auf, und eine versteckte
    # Datei trifft es nur, wenn es selbst mit „.“ beginnt.
    pattern = (getattr(word, "pattern", None) or "").rsplit("=", 1)[-1].rsplit("/", 1)[-1]
    return pattern.startswith(".") and fnmatch.fnmatchcase(".env", pattern)


def _env_allowed(command, positions):
    """Erlaubtliste: Befehle, die `.env` nennen, ohne den Inhalt zu lesen; `positions` sind die Stellen, die `.env` nennen."""
    program, args = _system_program(command[0]), command[1:]
    if program in ("ls", "stat"):
        return True
    if program == "test":
        return _is_existence_test(command, 1, len(command), positions)
    if program == "[":
        return args[-1:] == ["]"] and _is_existence_test(command, 1, len(command) - 1, positions)
    if program == "git":
        subcommand = _git_subcommand(command)
        return subcommand is not None and command[subcommand] == "check-ignore" and min(positions) > subcommand
    return False


def _system_program(word):
    """Name eines Programms ohne `/bin/` oder `/usr/bin/`; ein eigenes Skript wie `./ls` behält seinen Pfad."""
    return re.sub(r"^/(usr/)?bin/", "", word)


def _is_existence_test(command, start, end, positions):
    """`test -f .env`, `test -e .env`, auch mit `!` davor: nur nachsehen, ob die Datei da ist."""
    if command[start : start + 1] == ["!"]:
        start += 1
    return end - start == 2 and command[start] in ("-f", "-e") and positions == {start + 1}


def _is_template_copy(command, positions):
    """`cp .env.example <ordner>/.env` legt `.env` aus der Vorlage an, ohne sie zu lesen."""
    if _system_program(command[0]) != "cp":
        return False
    paths = [index for index, word in enumerate(command[1:], start=1) if not word.startswith("-")]
    flags = [word for word in command[1:] if word.startswith("-")]
    return (
        all(re.fullmatch(r"-[finpv]+", flag) for flag in flags)
        and len(paths) == 2
        and command[paths[0]].rsplit("/", 1)[-1] == ".env.example"
        and command[paths[1]].rsplit("/", 1)[-1] == ".env"
        and positions == {paths[1]}
    )


# Sicherungen ---------------------------------------------------------------------------------

BACKUP_SCRIPTS = {os.path.join(PROJECT, "scripts", name).casefold() for name in ("local-backup.ts", "restore-backup.ts")}
# So heißen Sicherungen (supabase/functions/create-backup), auch von Safari ausgepackt.
BACKUP_NAMES = ("bingo-2027-03-06t01-47-00-000z.json", "bingo-2027-03-06t01-47-00-000z.json.gz")
SEARCHES = {"grep", "egrep", "fgrep", "rg"}
# Optionen von `grep`, `rg` und `git grep`, deren Wert im nächsten Wort stehen kann.
SEARCH_SHORT_WITH_VALUE = "ABCmdDefg"
SEARCH_LONG_WITH_VALUE = {
    "--after-context", "--before-context", "--context", "--max-count", "--directories", "--devices", "--regexp", "--file",
    "--include", "--exclude", "--exclude-dir", "--exclude-from", "--label", "--glob",
}
READS_FILE = {"-f", "--file", "--exclude-from"}
INTERPRETER = re.compile(r"python[\d.]*|node|perl|ruby")


def _check_backups(words, command, cwd, feeds):
    """Eine Sicherung im Befehl ist gesperrt, außer in den Fällen der Erlaubtliste (`_backups_allowed`)."""
    offset = len(words) - len(command)
    texts = set()  # Stellen, die nur Text sind: Suchmuster und Werte von Optionen einer Suche
    for index, word in enumerate(command):
        program = _program(word)
        if program in SEARCHES or (program == "git" and _is_git_grep(command[index:])):
            search = _parse_search(command[index:])
            texts |= {index + position for position in search["texts"]}
            if _searches_backups(program, search, cwd) and _has_backups():
                raise Blocked("Suche, die auch die Sicherungen liest", BACKUP)
        if _runs_code(command[index:]) and any(BACKUP_MENTION.search(argument) for argument in command[index:]):
            raise Blocked("Programmtext, der die Sicherungen nennt", BACKUP)
    positions = {
        index - offset
        for index, word in enumerate(words)
        if index - offset not in texts and (index != offset or "/" in word) and _names_backups(word, cwd)
    }
    if positions and (min(positions) <= 0 or not _backups_allowed(command, positions, cwd, feeds)):
        raise Blocked("Sicherung lesen", BACKUP)


def _names_backups(word, cwd):
    """Ob ein Wort den Ordner der Sicherungen, etwas darin oder den Ordner `lokal` darüber nennt."""
    # Befehle in `$(…)` prüft der Zerleger als eigene Teile; hier zählt nur, was darum herum steht: `"$(git …)/lokal/…"`.
    own_text = re.sub(r"\$\([^()]*\)|`[^`]*`", "$", word)
    mentioned = BACKUP_MENTION.search(own_text) is not None
    if word.startswith("-") and "=" not in word and not mentioned:
        return False
    path = _resolve(word, cwd)
    pattern = _pattern(word)
    if pattern is None and any(char.isspace() for char in own_text) and not os.path.lexists(path):
        return False  # ein Text, etwa eine Commit-Nachricht
    if mentioned or _is_inside(path, BACKUP_FOLDER) or path.casefold() == os.path.dirname(BACKUP_FOLDER).casefold():
        return True
    return pattern is not None and any(_matches(pattern, cwd, target) for target in [BACKUP_FOLDER, *_backup_files()])


def _pattern(word):
    """Das Muster, das die Shell zu Dateinamen auflöst, oder None; `{a,b}` zählt vorsichtshalber wie `*`."""
    pattern = getattr(word, "pattern", None)
    braces = re.sub(r"\{[^{}\s]*,[^{}\s]*\}", "*", pattern or word)
    return pattern if braces == (pattern or word) else braces


def _matches(pattern, cwd, target):
    """Ob das Muster den Pfad `target` treffen kann; `**` steht für beliebig viele Ordner, wie in der Shell des Macs."""
    full = os.path.normpath(os.path.join(os.path.realpath(cwd), os.path.expanduser(pattern)))

    def match(parts, folders):
        if not parts or not folders:
            return parts == folders
        if parts[0] == "**":
            return match(parts[1:], folders) or match(parts, folders[1:])
        return fnmatch.fnmatchcase(folders[0], parts[0]) and match(parts[1:], folders[1:])

    return match(full.casefold().split(os.sep), target.casefold().split(os.sep))


def _backup_files():
    """Pfade, wie Sicherungen heißen, und die, die gerade da sind."""
    return [os.path.join(BACKUP_FOLDER, name) for name in (*BACKUP_NAMES, *_present_backups())]


def _present_backups():
    try:
        return os.listdir(BACKUP_FOLDER)
    except FileNotFoundError:
        return []


def _has_backups():
    return bool(_present_backups())


def _resolve(word, cwd):
    """Voller Pfad zu einem Wort, auch in der Form `--option=pfad` oder `feld=@pfad`."""
    return os.path.realpath(os.path.join(cwd, os.path.expanduser(word.rsplit("=", 1)[-1].removeprefix("@"))))


def _is_inside(path, folder):
    """Ob `path` der Ordner selbst ist oder darin liegt."""
    return (path.casefold() + os.sep).startswith(folder.casefold().rstrip(os.sep) + os.sep)


def _runs_code(words):
    """`python3 -c …`, `node -e …`: Programmtext im Befehl, in dem ein Pfad mitten im Text stehen kann."""
    return INTERPRETER.fullmatch(_program(words[0])) is not None and any(
        re.match(r"-[a-zA-Z]*[ceEp]|--(eval|print)", word) for word in words[1:]
    )


def _reads_code(words):
    """`python3 - <<EOF`, `bash <<EOF`: Das Programm liest seinen Text aus der Eingabe, die der Zerleger nur als Text kennt."""
    return any(
        (INTERPRETER.fullmatch(_program(word)) is not None or _program(word) in SHELLS)
        and all(argument.startswith("-") for argument in words[index + 1 :])
        for index, word in enumerate(words)
    )


def _backups_allowed(command, positions, cwd, feeds):
    """Erlaubtliste: Befehle, die eine Sicherung nennen, ohne ihren Inhalt auszugeben oder aus dem Ordner zu bringen.

    `ls` fehlt, weil Claude Code es wegen der Lesesperre in `.claude/settings.json` ohnehin abweist.
    """
    program, args = _system_program(command[0]), command[1:]
    flags = [arg for arg in args if arg.startswith("-")]
    if program in ("mkdir", "rm", "rmdir"):
        return True
    if program == "npm":
        return args[:1] == ["run"] and args[1:2] in (["db:backup"], ["db:restore"]) and min(positions) > 2
    if program == "node":
        return _resolve(args[0], cwd).casefold() in BACKUP_SCRIPTS
    if program == "tmutil":
        return args[:1] == ["addexclusion"]
    if program in ("gzip", "gunzip"):
        return all(re.fullmatch(r"-[dfkv1-9]+", flag) for flag in flags)  # ohne -c: Die Datei bleibt im Ordner
    if program in ("cp", "mv"):
        return all(re.fullmatch(r"-[finpv]+", flag) for flag in flags) and _is_inside(_resolve(args[-1], cwd), BACKUP_FOLDER)
    if program == "cd":
        return not _is_inside(_resolve(args[0], cwd), BACKUP_FOLDER)
    if program == "test" and len(args) == 2 and args[0] == "-d":
        return True
    return not feeds and program != "ls" and _env_allowed(command, positions)


def _is_git_grep(words):
    subcommand = _git_subcommand(words)
    return subcommand is not None and words[subcommand] == "grep"


def _parse_search(words):
    """Zerlegt `grep`, `rg` oder `git grep` in Optionen, Pfade und die Stellen, die nur Text sind (Muster, Werte)."""
    index = words.index("grep", 1) + 1 if _program(words[0]) == "git" else 1
    options, positionals, texts = [], [], set()
    while index < len(words):
        word = words[index]
        if not word.startswith("-") or word == "-":
            positionals.append(index)
            index += 1
            continue
        names, value = _search_options(word)
        separate = value is None and _takes_value(names[-1])
        if separate:
            value = words[index + 1] if index + 1 < len(words) else ""
        if names[-1] not in READS_FILE:
            texts |= {index, index + 1} if separate else {index}
        options += [(name, None) for name in names[:-1]] + [(names[-1], value)]
        index += 1 + separate
    if positionals and not any(name in ("-e", "--regexp", "-f", "--file") for name, _ in options):
        texts.add(positionals.pop(0))
    return {"options": options, "paths": [words[position] for position in positionals], "texts": texts}


def _search_options(word):
    """Namen in einem Wort wie `-rnA3` und der angehängte Wert der letzten Option, falls es einen gibt."""
    if word.startswith("--"):
        name, equals, value = word.partition("=")
        return [name], value if equals else None
    names = []
    for position, letter in enumerate(word[1:], start=1):
        names.append(f"-{letter}")
        if letter in SEARCH_SHORT_WITH_VALUE:
            return names, word[position + 1 :] or None
    return names, None


def _takes_value(name):
    return name in SEARCH_LONG_WITH_VALUE or (len(name) == 2 and name[1] in SEARCH_SHORT_WITH_VALUE)


def _searches_backups(program, search, cwd):
    """Ob eine Suche durch alle Unterordner die Sicherungen einschließt; `rg` und `git grep` lassen sie sonst aus (`.gitignore`)."""
    options = search["options"]
    names = {name for name, _ in options}
    if program == "rg":
        everywhere = any(name in ("-u", "--unrestricted") or name.startswith("--no-ignore") for name in names)
    elif program == "git":
        everywhere = "--no-index" in names
    else:
        everywhere = bool(names & {"-r", "-R", "--recursive", "--dereference-recursive"}) or any(
            name in ("-d", "--directories") and value == "recurse" for name, value in options
        )
    if not everywhere:
        return False
    globs = [value for name, value in options if name in ("-g", "--glob") and value]
    excluded = [value for name, value in options if name == "--exclude-dir" and value] + [value[1:] for value in globs if value[0] == "!"]
    if any(fnmatch.fnmatchcase(folder, value.strip("/")) for value in excluded for folder in ("lokal", "sicherungen")):
        return False
    included = [value for name, value in options if name == "--include" and value] + [value for value in globs if value[0] != "!"]
    files = [os.path.basename(path).casefold() for path in _backup_files()]
    if included and not any(fnmatch.fnmatchcase(file, value.casefold()) for value in included for file in files):
        return False
    return any(_covers_backups(path, cwd) for path in search["paths"] or ["."])


def _covers_backups(path, cwd):
    """Ob eine Suche ab `path` in den Ordner der Sicherungen kommt; ein Pfad aus Variable oder `$(…)` könnte es."""
    if "$" in path or "`" in path or _is_inside(BACKUP_FOLDER, _resolve(path, cwd)):
        return True
    pattern = _pattern(path)
    return pattern is not None and any(_matches(pattern, cwd, folder) for folder in (BACKUP_FOLDER, os.path.dirname(BACKUP_FOLDER)))


# Git ---------------------------------------------------------------------------------------

GIT_OPTIONS_WITH_VALUE = {"-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--super-prefix"}
PUSH_OPTIONS_WITH_VALUE = {"--push-option", "--repo", "--receive-pack", "--exec"}
PUSH_FORBIDDEN = {"--mirror", "--all", "--branches", "--delete", "--prune"}


def _git_subcommand(words):
    """Stelle des Git-Befehls (etwa `push`) nach den allgemeinen Optionen, oder None."""
    index = 1
    while index < len(words) and words[index].startswith("-"):
        index += 1 + (words[index] in GIT_OPTIONS_WITH_VALUE)
    return index if index < len(words) else None


def _check_git(words, cwd):
    index = 1
    repo_dir = cwd
    while index < len(words) and words[index].startswith("-"):
        if words[index] in GIT_OPTIONS_WITH_VALUE:
            if words[index] == "-C" and index + 1 < len(words):
                repo_dir = os.path.join(repo_dir, os.path.expanduser(words[index + 1]))
            index += 1
        index += 1
    if index < len(words) and words[index] == "push":
        _check_push(words[index + 1 :], repo_dir)


def _check_push(args, repo_dir):
    positional = []
    index = 0
    while index < len(args):
        arg = args[index]
        if "$" in arg or "`" in arg:
            raise Blocked(f"git push mit Ziel oder Option aus Variable oder $(…) ({arg}), nicht prüfbar", NAME_BRANCH)
        if arg == "--":
            positional += args[index + 1 :]
            break
        if arg.startswith("--"):
            name = arg.split("=", 1)[0]
            if name in PUSH_FORBIDDEN or name.startswith("--force"):
                raise Blocked(f"git push {name}")
            if name in PUSH_OPTIONS_WITH_VALUE and "=" not in arg:
                index += 1
        elif arg.startswith("-") and len(arg) > 1:
            index += _check_short_push_options(arg)
        else:
            positional.append(arg)
        index += 1
    refspecs = positional[1:]
    if not refspecs:
        raise Blocked("git push ohne ausdrückliches Ziel (die eingestellte Zuordnung kann auf main zeigen)", NAME_TARGET)
    for refspec in refspecs:
        _check_refspec(refspec, repo_dir)


def _check_short_push_options(arg):
    """Prüft Kurzoptionen wie `-uf`; gibt 1 zurück, wenn der nächste Teil der Wert von `-o` ist."""
    for position, letter in enumerate(arg[1:], start=1):
        if letter in "fd":
            raise Blocked(f"git push -{letter}")
        if letter == "o":
            return 1 if position == len(arg) - 1 else 0
    return 0


def _check_refspec(refspec, repo_dir):
    if refspec.startswith("+"):
        raise Blocked(f"git push mit Force ({refspec})")
    source, colon, target = refspec.partition(":")
    if colon and not source:
        raise Blocked(f"git push löscht einen Zweig ({refspec})")
    target = target or source
    if target in ("HEAD", "@"):
        target = _current_branch(repo_dir)
    name = target.removeprefix("refs/").removeprefix("heads/")
    if name == PROTECTED_BRANCH or (any(char in name for char in "*?[") and fnmatch.fnmatchcase(PROTECTED_BRANCH, name)):
        raise Blocked(f"git push auf {PROTECTED_BRANCH} ({refspec})")


def _current_branch(repo_dir):
    try:
        result = subprocess.run(  # noqa: S603 -- fester Git-Aufruf, nur lesend
            ["git", "-C", repo_dir, "symbolic-ref", "--short", "-q", "HEAD"],  # noqa: S607 -- git aus dem PATH wie in der Sitzung
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
    except (OSError, subprocess.SubprocessError) as error:
        raise Blocked("aktueller Zweig für HEAD nicht ermittelbar", NAME_TARGET) from error
    branch = result.stdout.strip()
    if result.returncode != 0 or not branch:
        raise Blocked("aktueller Zweig für HEAD nicht ermittelbar", NAME_TARGET)
    return branch


# gh ----------------------------------------------------------------------------------------

API_OPTIONS_WITH_VALUE = {
    "-X", "--method", "-f", "--raw-field", "-F", "--field", "-H", "--header", "--input",
    "-q", "--jq", "-t", "--template", "--hostname", "--cache", "-p", "--preview",
}
API_SHORT_WITH_VALUE = {"-X", "-f", "-F", "-H", "-q", "-t", "-p"}
MERGE_PATH = re.compile(r"(^|/)pulls/[^/]+/merge/?$")
# Schutzregeln und Einstellungen eines Repos: das Repo selbst (Sichtbarkeit, Name, Archiv,
# Löschen), Rulesets, Zweigschutz, Einstellungen der Prüfabläufe und Begrenzung auf Mitwirkende.
# Für jedes Repo, auch über `repositories/<nummer>`, den zweiten Weg der API zu einem Repo.
SETTINGS_PATH = re.compile(
    r"^(api/v3/)?(repos/[^/]+/[^/]+|repositories/[^/]+)"
    r"(/(rulesets|branches/.+/protection|actions/permissions|interaction-limits)(/.*)?)?/?$",
    re.IGNORECASE,
)
REPO_COMMANDS = {"edit", "rename", "archive", "unarchive", "delete"}
# Ziele, bei denen ein Inhalt aus `--input` ein Issue, ein Label oder einen Pull Request ändern oder GraphQL schreiben könnte.
INPUT_PATH = re.compile(r"^graphql$|(^|/)(issues|pulls|labels)(/|$)")
MUTATION = re.compile(r"\bmutation\b", re.IGNORECASE)


def _positionals(args):
    """Teile ohne Optionen; der Wert von `-R`/`--repo` zählt nicht mit."""
    result = []
    skip = False
    for arg in args:
        if skip:
            skip = False
        elif arg in ("-R", "--repo"):
            skip = True
        elif not arg.startswith("-"):
            result.append(arg)
    return result


def _check_gh(words):
    args = words[1:]
    command = _positionals(args)[:2]
    if command[:1] == ["api"]:
        _check_api(args[args.index("api") + 1 :])
    elif command == ["pr", "merge"]:
        raise Blocked("gh pr merge")
    elif command[:1] == ["repo"] and command[1:] and command[1] in REPO_COMMANDS:
        raise Blocked(f"Einstellungen des Repos ändern (gh repo {command[1]})")


def _option(arg, following):
    """Name und Wert einer Option in den Formen `--name wert`, `--name=wert`, `-n wert` und `-nwert`."""
    if arg.startswith("--"):
        name, equals, value = arg.partition("=")
        return name, value if equals else (following[0] if following else None)
    if arg.startswith("-") and len(arg) > 2:
        return arg[:2], arg[2:]
    if arg.startswith("-"):
        return arg, following[0] if following else None
    return None, None


def _check_api(args):
    """Prüft `gh api`; Inhalte liest der Prüfschritt nie aus Dateien, sie müssen im Befehl stehen."""
    endpoint, method, fields, inputs = _parse_api(args)
    path = re.sub(r"^https?://[^/]+/", "", endpoint or "", flags=re.IGNORECASE).lstrip("/")
    path = re.split(r"[?#]", path, maxsplit=1)[0]
    # Wie bei gh: ohne -X wird die Anfrage mit Feldern oder --input zum POST, sonst GET.
    effective = (method or ("POST" if fields or inputs else "GET")).upper()
    if SETTINGS_PATH.search(path) and effective != "GET":
        raise Blocked(f"Schutzregeln oder Einstellungen des Repos ändern ({effective} {path})")
    if MERGE_PATH.search(path) and (method or "").upper() != "GET":
        raise Blocked("Pull Request über gh api übernehmen")
    for name, value, from_file in fields:
        query = path == "graphql" and name == "query"
        if (query or name.startswith("labels")) and from_file:
            raise Blocked(f"gh api mit {name} aus einer Datei, Inhalt nicht prüfbar", INLINE)
        if query and MUTATION.search(value):
            raise Blocked("gh api graphql mit mutation")
    if inputs and INPUT_PATH.search(path):
        raise Blocked("gh api --input, Inhalt nicht prüfbar", INLINE)


def _parse_api(args):
    endpoint, method, fields, inputs = None, None, [], []
    index = 0
    while index < len(args):
        arg = args[index]
        # `-i` (Kopfzeilen zeigen) ist die einzige Kurzoption ohne Wert; gh liest `-iX DELETE` wie `-i -X DELETE`.
        while arg.startswith("-i") and len(arg) > 2:
            arg = "-" + arg[2:]
        name, value = _option(arg, args[index + 1 : index + 2])
        if name is None:
            endpoint = endpoint or arg
        elif name in API_OPTIONS_WITH_VALUE and value is not None:
            if name in ("-X", "--method"):
                method = value
            elif name in ("-f", "--raw-field", "-F", "--field"):
                key, _, field_value = value.partition("=")
                fields.append((key, field_value, name in ("-F", "--field") and field_value.startswith("@")))
            elif name == "--input":
                inputs.append(value)
            if "=" not in arg[2:] and not (name in API_SHORT_WITH_VALUE and len(arg) > 2):
                index += 1
        index += 1
    return endpoint, method, fields, inputs


# --- Aufruf durch Claude Code -----------------------------------------------------------------


def main():
    """Liest den Aufruf von Claude Code und gibt 0 (durchlassen) oder 2 (abweisen) zurück."""
    try:
        data = json.load(sys.stdin)
        if data.get("tool_name") != "Bash":
            return 0
        check(data["tool_input"]["command"], data.get("cwd") or os.getcwd())
    except Blocked as blocked:
        sys.stderr.write(blocked.text() + "\n")
        return 2
    # Sicherer Stillstand: Ein Fehler im Prüfschritt darf keinen gesperrten Befehl durchlassen.
    # Deshalb hier bewusst jeder Fehler, und der Befehl wird abgewiesen statt ausgeführt.
    except Exception as error:
        blocked = Blocked(f"Fehler im Prüfschritt .claude/hooks/sperren.py ({type(error).__name__})", SIMPLE)
        sys.stderr.write(blocked.text() + "\n")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
