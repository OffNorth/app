-- Emplacement « archive » de l'état du bot (anciens trades des comptes, lus par le site à la demande).
-- La contrainte d'origine n'autorisait que 'main' et 'test' : l'envoi de l'archive échouait en HTTP 500.
alter table marches.bot_live drop constraint if exists bot_live_slot_check;
alter table marches.bot_live add constraint bot_live_slot_check check (slot = any (array['main'::text, 'test'::text, 'archive'::text]));
