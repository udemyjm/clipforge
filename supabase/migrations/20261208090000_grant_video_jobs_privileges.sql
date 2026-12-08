-- Le projet n'accorde pas automatiquement de droits sur les nouvelles tables de public.
-- On part de zéro puis on n'accorde que le nécessaire. La RLS reste le filtre par utilisateur.
revoke all on table public.video_jobs from anon, authenticated, service_role;

-- Utilisateurs connectés : lire, créer et supprimer leurs lignes (pas de UPDATE : voir CLAUDE.md).
grant select, insert, delete on table public.video_jobs to authenticated;

-- Serveur (clé service role) : met à jour status / video_path / error.
grant select, insert, update, delete on table public.video_jobs to service_role;
