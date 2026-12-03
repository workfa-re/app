-- Give an active iPhone a short opportunity to present the conversation in-app.
-- If it leaves the foreground before answering, the lease expires and APNs rings normally.
create table chat_media_private.foreground_call_devices(
 owner_id uuid not null references public.profiles(id) on delete cascade, device uuid not null,
 last_seen timestamptz not null default now(), primary key(owner_id,device)
);
alter table chat_media_private.foreground_call_devices enable row level security;
revoke all on chat_media_private.foreground_call_devices from public,anon,authenticated,service_role;

create function public.chat_rtc_foreground(p_device uuid,p_ready boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or p_device is null then raise exception 'Gerät nicht verfügbar.'; end if;
 if not coalesce(p_ready,false) then
  delete from chat_media_private.foreground_call_devices where owner_id=auth.uid() and device=p_device; return;
 end if;
 if exists(select from chat_media_private.devices where owner_id=auth.uid() and device=p_device and platform='ios' and ready and seen_at>now()-interval '45 seconds') then
  insert into chat_media_private.foreground_call_devices values(auth.uid(),p_device,now())
   on conflict(owner_id,device) do update set last_seen=excluded.last_seen;
 end if;
end $$;

create function chat_media_private.foreground_grace() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select from public.chat_audio_calls c join chat_media_private.foreground_call_devices d
  on d.owner_id=c.callee and d.device=new.device and d.last_seen>now()-interval '27 seconds' where c.id=new.call_id)
 then new.retry_at=greatest(now()+interval '3 seconds',new.retry_at); end if;
 return new;
end $$;
create trigger foreground_grace before insert on chat_media_private.voip_ring_attempts for each row execute function chat_media_private.foreground_grace();

create function public.chat_rtc_foreground_ring(p_call uuid,p_device uuid) returns boolean language plpgsql security definer set search_path='' as $$
declare c public.chat_audio_calls; id uuid;
begin
 select * into c from public.chat_audio_calls where chat_audio_calls.id=p_call and callee=auth.uid();
 if not found or not chat_media_private.ringable(c) or chat_media_private.owns_device(c,p_device) is not true
    or (c.callee_device is not null and c.callee_device<>p_device) then return false; end if;
 if not exists(select from chat_media_private.voip_ring_queue where call_id=p_call) then return true; end if;
 insert into chat_media_private.voip_ring_attempts(call_id,device,retry_at) values(p_call,p_device,now()+interval '8 seconds')
  on conflict on constraint voip_ring_attempts_pkey do update set retry_at=excluded.retry_at
  where voip_ring_attempts.attempts=0 and not voip_ring_attempts.finished and voip_ring_attempts.lease is null
  returning call_id into id;
 return id is not null;
end $$;
revoke all on function chat_media_private.foreground_grace(),public.chat_rtc_foreground(uuid,boolean),public.chat_rtc_foreground_ring(uuid,uuid) from public,anon,authenticated;
grant execute on function public.chat_rtc_foreground(uuid,boolean),public.chat_rtc_foreground_ring(uuid,uuid) to authenticated;
