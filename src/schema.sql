create table if not exists users(id serial primary key, email text unique not null, name text not null, hash text not null, role text not null default 'fan' check (role in ('fan','admin')));
create table if not exists matches(id text primary key, name text not null);
create table if not exists balls(match_id text references matches, seq int, innings int not null, over_no int not null, legal boolean not null, runs int not null, wicket boolean not null, batter text not null, bowler text not null, extra text, commentary text, primary key(match_id,seq));
create table if not exists predictions(user_id int references users, match_id text references matches, innings int, over_no int, bucket text not null check (bucket in ('0-5','6-10','11+')), points int, primary key(user_id,match_id,innings,over_no));
create table if not exists chat(id serial primary key, match_id text references matches, user_id int references users, text text not null, created_at timestamptz default now());
insert into matches values('demo','Lions vs Tigers') on conflict do nothing;
create table if not exists summaries(match_id text references matches, innings int, highlights jsonb not null, primary key(match_id, innings));
