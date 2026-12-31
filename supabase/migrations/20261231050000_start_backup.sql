-- Die Sicherung jede Nacht starten (Issue #116, NFA-03): Die Datenbank ruft das Programm supabase/functions/create-backup auf.
-- Ergänzt 20261231040000_backup.sql. Warum so: docs/entscheidungen.md, 2026-12-31 „Sicherung läuft jede Nacht (#116)“.

-- Wie `start_reminders`: Adresse und Geheimnis hinterlegt Sebastian verschlüsselt im Vault, nur in der echten Datenbank
-- (docs/betrieb.md, Schritt F); fehlt eins davon, wie in der Testdatenbank, passiert nichts. In der Anfrage steht außer dem
-- Geheimnis nichts; es kann nur dieses eine Programm starten. `x-region` ist Frankfurt.
create function public.start_backup() returns void
  language plpgsql volatile set search_path = '' as $$
  declare
    target text := (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'backup_url');
    secret text := (select s.decrypted_secret from vault.decrypted_secrets s where s.name = 'backup_secret');
  begin
    if target is null or secret is null then
      return;
    end if;
    perform net.http_post(
      url := target,
      body := '{}'::jsonb,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-start-secret', secret, 'x-region', 'eu-central-1'),
      timeout_milliseconds := 150000
    );
  end
  $$;

revoke all on function public.start_backup() from public, anon, authenticated, service_role;

-- Weltzeit; in Deutschland 2:47 Uhr (Winter) bzw. 3:47 Uhr (Sommer), wenn kaum jemand spielt. Nach dem nächtlichen Löschen der
-- Fotos und Videos (.github/workflows/loeschen.yml), damit die Sicherung meist schon den Stand danach zeigt.
select cron.schedule('sicherung', '47 1 * * *', 'select public.start_backup()');
