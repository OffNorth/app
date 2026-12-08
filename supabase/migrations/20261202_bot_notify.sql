-- Réservé aux notifications push des événements du bot (non utilisé pour l'instant : les notifications du bot sont
-- affichées par le site lui-même quand il est ouvert). Colonnes sans effet sur le reste.
alter table marches.devices add column if not exists bot_on boolean not null default false;
alter table marches.devices add column if not exists bot_sent timestamptz;
