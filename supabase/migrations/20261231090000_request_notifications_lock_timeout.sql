-- Unabhängige Prüfung zu #118, Befund G1: Wird gerade das Konto eines Mitspielers gelöscht, wartete eine Bestätigungsanfrage
-- beim Einreihen der Mitteilungen so lange, bis die Datenbank sie ganz abbrach. Jetzt gibt nur die Mitteilung auf, wie bei
-- den Bingos (20261231080000_request_and_bingo_notifications.sql).
alter function public.notify_request() set lock_timeout = '3s';
