create extension if not exists pg_trgm;

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  full_name text, phone text,
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz default now()
);
create table reports (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles,
  type text not null check (type in ('lost','found')),
  item_name text not null, category text not null, colour text not null,
  brand text default '', description text not null, location text not null,
  event_date date not null, photo_url text, details text default '',
  status text not null default 'open' check (status in ('open','claimed','returned','rejected')),
  created_at timestamptz default now()
);
create table notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles,
  lost_report_id bigint not null references reports,
  found_report_id bigint not null references reports,
  score int not null, is_read boolean default false,
  created_at timestamptz default now(),
  unique (lost_report_id, found_report_id)   -- no duplicate alerts
);
create table claims (
  id bigint generated always as identity primary key,
  report_id bigint not null references reports,
  user_id uuid not null references profiles,
  evidence text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz default now(),
  unique (report_id, user_id)
);
create unique index one_winner on claims (report_id) where status = 'approved';
create table status_history (
  id bigint generated always as identity primary key,
  report_id bigint not null references reports,
  old_status text, new_status text,
  changed_by uuid references profiles,
  changed_at timestamptz default now()
);

create function is_admin() returns boolean language sql security definer set search_path = public as
$$ select exists(select 1 from profiles where id = auth.uid() and role = 'admin') $$;

create function new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, full_name, phone)
  values (new.id, new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'phone');
  return new;
end $$;
create trigger on_signup after insert on auth.users for each row execute function new_user();

-- Matching score out of 100
create function match_score(l reports, f reports) returns int
language sql stable set search_path = public, extensions as $$
  select case when l.category <> f.category or f.event_date < l.event_date - 1 then 0 else
    30
    + case when lower(trim(l.colour)) = lower(trim(f.colour)) then 15 else 0 end
    + case when l.brand <> '' and lower(trim(l.brand)) = lower(trim(f.brand)) then 15 else 0 end
    + case when similarity(l.location, f.location) > 0.3 then 15 else 0 end
    + case when f.event_date - l.event_date <= 7 then 10
           when f.event_date - l.event_date <= 30 then 5 else 0 end
    + round(15 * least(1, 2 * similarity(l.item_name||' '||l.description, f.item_name||' '||f.description)))::int
  end
$$;

create function find_matches() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into notifications (user_id, lost_report_id, found_report_id, score)
  select l.user_id, l.id, f.id, match_score(l, f)
  from reports l join reports f on l.type = 'lost' and f.type = 'found'
  where new.id in (l.id, f.id) and l.status = 'open' and f.status = 'open'
    and l.user_id <> f.user_id and match_score(l, f) >= 60
  on conflict do nothing;
  return new;
end $$;
create trigger match_after_insert after insert on reports for each row execute function find_matches();

create function log_status() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status <> new.status then
    insert into status_history (report_id, old_status, new_status, changed_by)
    values (new.id, old.status, new.status, auth.uid());
  end if;
  return new;
end $$;
create trigger track_status after update on reports for each row execute function log_status();

create function after_review() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'approved' then
    update reports set status = 'claimed' where id = new.report_id;
    update claims set status = 'rejected' where report_id = new.report_id and status = 'pending';
  end if;
  return new;
end $$;
create trigger on_review after update on claims for each row execute function after_review();

alter table profiles enable row level security;
alter table reports enable row level security;
alter table notifications enable row level security;
alter table claims enable row level security;
alter table status_history enable row level security;

create policy p_read on profiles for select using (id = auth.uid() or is_admin());
create policy r_read on reports for select using ((type='found' and status<>'rejected') or user_id = auth.uid() or is_admin());
create policy r_add on reports for insert with check (user_id = auth.uid() and status = 'open');
create policy r_edit on reports for update using (is_admin());
create policy n_read on notifications for select using (user_id = auth.uid() or is_admin());
create policy n_edit on notifications for update using (user_id = auth.uid());
create policy c_read on claims for select using (user_id = auth.uid() or is_admin());
create policy c_add on claims for insert with check (user_id = auth.uid() and status = 'pending' and exists(
  select 1 from reports r where r.id = report_id and r.type='found' and r.status='open' and r.user_id <> auth.uid()));
create policy c_edit on claims for update using (is_admin());
create policy h_read on status_history for select using (is_admin() or exists(
  select 1 from reports r where r.id = report_id and r.user_id = auth.uid()));

revoke all on profiles, reports, notifications, claims, status_history from anon, authenticated;
grant select on reports to anon;
grant select on profiles, reports, notifications, claims, status_history to authenticated;
grant insert on reports, claims to authenticated;
grant update on reports, claims to authenticated;
grant update (is_read) on notifications to authenticated;
grant execute on function is_admin() to anon, authenticated;

insert into storage.buckets (id, name, public) values ('item-photos','item-photos',true);
create policy photo_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'item-photos' and (storage.foldername(name))[1] = auth.uid()::text);