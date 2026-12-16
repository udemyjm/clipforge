# clipforge

Générateur de vidéos IA. Next.js (App Router, TypeScript strict) + Tailwind v4 + Supabase + Vercel Hobby.

## Règles
- `SUPABASE_SERVICE_ROLE_KEY` et `HF_TOKEN` : serveur uniquement. Jamais de préfixe `NEXT_PUBLIC_`, jamais commitées, jamais dans le chat.
- Pas de librairie UI lourde. Tailwind uniquement.
- Providers vidéo dans `lib/providers/` (interface `VideoProvider`, erreurs typées `QuotaExceededError` / `ProviderError`). Un seul provider pour l'instant (Hugging Face), pas de fallback.
- Génération asynchrone : `POST /api/generate` insère un job `queued`, puis `after()` fait le travail (maxDuration 300). Polling côté client toutes les 5 s. Pas de Realtime, pas de cron.
- Les mises à jour de `video_jobs` (status, video_path, error) passent par le client service role côté serveur : aucune policy UPDATE pour les utilisateurs.
- Types DB dans `lib/database.types.ts` (générés via MCP Supabase après chaque migration).
- Migrations SQL versionnées dans `supabase/migrations/`.

## Workflow
Une étape à la fois. `npm run typecheck` et `npm run build` avant de passer à la suivante.
Test du provider seul : `npm run test:generate -- "prompt" 2`.

## Auth
Email + mot de passe (Supabase). La confirmation d'email passe par le template par défaut, non éditable sans SMTP personnalisé. Pas de magic link ni de code par email : les scanners de messagerie consomment les liens à usage unique.

## Space Hugging Face
`HF_SPACE_ID` est interchangeable : `lib/providers/huggingface.ts` lit l'API du Space (`view_api`) pour trouver l'endpoint et nommer `prompt` / durée ou nombre d'images. Les Spaces gratuits tombent ou se mettent en pause : vérifier qu'il affiche "Running" avant de le configurer, puis redéployer (une variable Vercel modifiée ne s'applique qu'au déploiement suivant).
`HF_FALLBACK_SPACE_ID` (optionnel) : Space de repli essayé si `HF_SPACE_ID` échoue (`lib/providers/index.ts`, le prioritaire est limité à 110 s dans ce cas). Les Spaces Wan 2.2 "Lightning" (zerogpu-aoti) exigent une image : inutilisables en texte vers vidéo.
Si l'endpoint du Space exige une image de départ (`input_image` sans valeur par défaut, ex. Wan 2.2 TI2V), `huggingface.ts` la crée d'abord avec `HF_IMAGE_SPACE_ID` (défaut `evalstate/flux1_schnell`) puis l'envoie au Space vidéo ; sans image la vidéo reste grise.
`HF_EXTRA_PARAMS` (JSON, optionnel) est fusionné aux paramètres du Space pour réduire le temps de génération (LTX Video distilled, ZeroGPU, ~35 s pour 2 s de vidéo : `{"mode":"text-to-video","height_ui":512,"width_ui":704}` ; vérifier le matériel du Space via l'API HF : `zero-a10g` = GPU, `cpu-basic` = inutilisable). Les logs `[huggingface]` indiquent l'état dans la file (pending / generating) ; à l'expiration (150 s) le calcul est annulé côté Space.

## Clipping (/studio/clips)
- Analyse : `lib/clips/analyze.ts` envoie le lien YouTube à Gemini (`GEMINI_API_KEY`, `GEMINI_MODEL`), résultat dans `clip_jobs`. Limite 5 par jour (API + trigger SQL).
- Export : 100 % navigateur (`lib/clips/render.ts`, canvas + MediaRecorder, temps réel). Source : fichier local, sinon enregistrement de l'onglet pendant la lecture du lecteur YouTube (`capture.ts` + `youtube-player.ts`, Region Capture, Chromium bureau). Aucun téléchargement YouTube côté serveur (IP datacenter bloquées). Capture d'onglet non testable en environnement sans écran : à valider à la main.
- Parcours (`app/studio/clips/`) : `new-clip.tsx` (1. lien + aperçu via `/api/clips/preview` / oEmbed, 2. réglages moments + format, 3. lancement) puis `folder.tsx` fabrique les clips un par un (`producer.tsx`) et `lib/clips/save.ts` les range. Un dossier = une vidéo (`clip_jobs` groupés par `video_id`), ses clips sont dans `clip_files` + bucket privé `clips` (`{user_id}/{video_id}/…`, 50 Mo max, débit réduit automatiquement par `fitBitrate`). Envoi direct du navigateur vers Storage (pas de passage par Vercel).
- Sous-titres : `/api/transcribe` vers Groq Whisper (`GROQ_API_KEY`), horodatage mot à mot.
