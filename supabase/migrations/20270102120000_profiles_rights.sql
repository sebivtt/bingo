-- Rechte an profiles genau wie vereinbart (Issue #61). Nichts wird gelockert, niemand sieht mehr oder weniger als vorher.

-- Die erste Migration entzog nur einzelne Rechte; MAINTAIN (Tabelle sperren oder neu ordnen, ab Postgres 17) blieb übrig.
-- Deshalb alles entziehen und neu vergeben, wie bei games, players und tasks (20261205140000_games_grants.sql).
revoke all on public.profiles from authenticated;
grant select, insert, update on public.profiles to authenticated;

-- Überflüssig seit „Mitspieler sehen die Namen ihrer Mitspieler“ (20261205190000_manage_players.sql): Der Ersteller ist immer
-- Mitspieler seines Spiels, er kann weder austreten noch entfernt werden.
drop policy "Mitspieler sehen den Namen des Erstellers" on public.profiles;
