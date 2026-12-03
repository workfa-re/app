-- A PushKit token belongs to one signed-in installation. It never leaves the server for another member.
create table chat_media_private.voip_installations (
  owner_id uuid not null references public.profiles(id) on delete cascade,
  device uuid not null, token text not null unique, environment text not null,
  updated_at timestamptz not null default now(), primary key(owner_id,device),
  check (environment in ('sandbox','production')), check (token ~ '^[0-9a-f]{64,200}$')
);
alter table chat_media_private.voip_installations enable row level security;

create function public.chat_voip_register(p_device uuid,p_token text,p_environment text,p_owner uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
  if auth.uid() is null or p_owner is distinct from auth.uid() then raise exception 'Anmeldung erforderlich.'; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_token,78621));
  delete from chat_media_private.voip_installations where token=p_token and (owner_id,device)<>(p_owner,p_device);
  insert into chat_media_private.voip_installations(owner_id,device,token,environment) values(p_owner,p_device,p_token,p_environment)
  on conflict(owner_id,device) do update set token=excluded.token, environment=excluded.environment, updated_at=now();
end $$;
create function public.chat_voip_unregister(p_device uuid) returns void language sql security definer set search_path='' as $$
  delete from chat_media_private.voip_installations where owner_id=auth.uid() and device=p_device;
$$;

create function chat_media_private.push_settings() returns table(endpoint text,secret text)
language plpgsql stable security definer set search_path='' as $$
begin
  if to_regclass('vault.decrypted_secrets') is null or
     to_regprocedure('net.http_post(text,jsonb,jsonb,jsonb,integer)') is null then return; end if;
  return query execute $query$select url, key from (select
    max(decrypted_secret) filter(where name='jobbridge_voip_dispatch_url') url,
    max(decrypted_secret) filter(where name='jobbridge_voip_dispatch_secret') key
    from vault.decrypted_secrets where name in ('jobbridge_voip_dispatch_url','jobbridge_voip_dispatch_secret')) v
    where url ~ '^https://' and length(key)>=32$query$;
end $$;

create or replace function public.chat_rtc_availability(p_application_id uuid,p_app_only boolean) returns text
language sql stable security definer set search_path='' as $$
  with peer as (select public.chat_partner(p_application_id) id where public.chat_call_writable(p_application_id)),
  known as (select d.ready and d.seen_at>now()-interval '45 seconds' ready from chat_media_private.devices d join peer on peer.id=d.owner_id
              where not p_app_only or d.platform='ios'
            union all select exists(select from chat_media_private.push_settings())
              from chat_media_private.voip_installations i join peer on peer.id=i.owner_id where i.updated_at>now()-interval '90 days')
  select case when bool_or(ready) then 'available' when count(*)>0 then 'offline' else 'unknown' end from known;
$$;
create or replace function chat_media_private.owns_device(c public.chat_audio_calls,d uuid) returns boolean language sql stable set search_path='' as $$
  select (c.caller=auth.uid() and c.caller_device=d) or (c.callee=auth.uid() and
    (c.callee_device=d or (c.callee_device is null and (
       exists(select from chat_media_private.devices where owner_id=auth.uid() and device=d and ready and seen_at>now()-interval '45 seconds'
              and (not c.ios_receiver_only or platform='ios')) or
       exists(select from chat_media_private.voip_installations where owner_id=auth.uid() and device=d and updated_at>now()-interval '90 days')
    ))));
$$;

create function chat_media_private.enqueue_ring() returns trigger language plpgsql security definer set search_path='' as $$
declare cfg record;
begin
  if not exists(select from chat_media_private.voip_installations where owner_id=new.callee and updated_at>now()-interval '90 days') then return new; end if;
  select * into cfg from chat_media_private.push_settings();
  if found then
    execute 'select net.http_post(url:=$1, body:=$2, headers:=$3, timeout_milliseconds:=8000)'
      using cfg.endpoint,jsonb_build_object('call',new.id),jsonb_build_object('Authorization','Bearer '||cfg.secret,'Content-Type','application/json');
  end if;
  return new;
exception when others then
  raise warning 'JobBridge VoIP queue unavailable (%)',sqlstate;
  return new;
end $$;
create trigger chat_rtc_ring_push after insert on public.chat_audio_calls
for each row when (new.rtc_kind is not null and new.status='ringing') execute function chat_media_private.enqueue_ring();

create function public.chat_voip_dispatch_targets(p_call uuid)
returns table(owner_id uuid,device uuid,token text,environment text,name text,kind text) language sql stable security definer set search_path='' as $$
  select i.owner_id,i.device,i.token,i.environment,coalesce(nullif(p.company_name,''),nullif(p.full_name,''),'JobBridge'), c.rtc_kind
  from public.chat_audio_calls c join chat_media_private.voip_installations i on i.owner_id=c.callee join public.profiles p on p.id=c.caller
  where c.id=p_call and c.status='ringing' and c.rtc_kind is not null and public.chat_call_live(c)
    and i.updated_at>now()-interval '90 days' order by i.updated_at desc limit 8;
$$;
create function public.chat_voip_drop_token(p_owner uuid,p_device uuid,p_token text) returns void language sql security definer set search_path='' as $$
  delete from chat_media_private.voip_installations where owner_id=p_owner and device=p_device and token=p_token;
$$;
revoke all on function chat_media_private.push_settings(), chat_media_private.enqueue_ring() from public,anon,authenticated;
revoke all on function public.chat_voip_register(uuid,text,text,uuid),public.chat_voip_unregister(uuid) from public,anon;
grant execute on function public.chat_voip_register(uuid,text,text,uuid),public.chat_voip_unregister(uuid) to authenticated;
revoke all on function public.chat_voip_dispatch_targets(uuid),public.chat_voip_drop_token(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.chat_voip_dispatch_targets(uuid),public.chat_voip_drop_token(uuid,uuid,text) to service_role;
