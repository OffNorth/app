-- Relais des bougies MT5 : le PC de l'utilisateur les envoie, le bot les lit (fonction Edge « mt5 »).
create table if not exists marches.mt5_feed (
  id int primary key default 1 check (id = 1),
  key_hash text not null,
  seen_at timestamptz,
  info jsonb
);
create table if not exists marches.mt5_bars (
  market text not null,
  tf int not null,
  t bigint not null,
  o double precision not null, h double precision not null, l double precision not null, c double precision not null,
  v double precision not null default 0,
  primary key (market, tf, t)
);
alter table marches.mt5_feed enable row level security;
alter table marches.mt5_bars enable row level security;
