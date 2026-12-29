-- Anmeldungen beenden, die mit einem Passwort entstanden sind (Issue #56, unabhängige Prüfung, Befund 3). Ein geleertes
-- Passwort beendet sie nicht, sie ließen sich weiter erneuern. Die App meldet nur mit Code oder Link an; der
-- Anmeldedienst merkt sich je Anmeldung die Art, deshalb bleiben alle Anmeldungen aus der App bestehen.
delete from auth.sessions
where id in (select session_id from auth.mfa_amr_claims where authentication_method = 'password');
