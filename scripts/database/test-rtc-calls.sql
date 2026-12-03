-- Run with psql -v ON_ERROR_STOP=1 against a disposable migrated database.
begin;
set local plpgsql.check_asserts=on;
create temporary table rtc_fixture as select gen_random_uuid() a, gen_random_uuid() b, gen_random_uuid() outsider,
  gen_random_uuid() thread,gen_random_uuid() ios_a,gen_random_uuid() ios_b,gen_random_uuid() web_b;
grant select on rtc_fixture to authenticated;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
  select id,id::text||'@rtc-test.invalid',now(),'{}' from rtc_fixture f cross join lateral (values(f.a),(f.b),(f.outsider)) users(id);
insert into public.chat_direct_threads(id,person_a,person_b) select thread,least(a,b),greatest(a,b) from rtc_fixture;

set local role authenticated;
do $$
declare f record; id1 uuid:=gen_random_uuid(); id2 uuid:=gen_random_uuid(); denied boolean; peer record;
  offer text:='v=0'||repeat('o',80); answer text:='v=0'||repeat('a',80);
begin
  select * into f from rtc_fixture;
  perform set_config('request.jwt.claim.sub',f.b::text,true);
  perform public.chat_rtc_presence(f.web_b,'web',true);
  perform set_config('request.jwt.claim.sub',f.a::text,true);
  perform public.chat_rtc_presence(f.ios_a,'ios',true);
  assert public.chat_rtc_availability(f.thread,true)='unknown', 'Web-only contact incorrectly shown as an iPhone receiver';
  denied:=false;
  begin perform public.chat_rtc_start(f.thread,f.ios_a,id1,'video'); exception when raise_exception then denied:=true; end;
  assert denied, 'iPhone called web-only contact';

  perform set_config('request.jwt.claim.sub',f.b::text,true);
  assert public.chat_rtc_start(f.thread,f.web_b,id1,'video')=id1;
  assert public.chat_rtc_start(f.thread,f.web_b,id1,'video')=id1, 'Retry created another call';
  assert not exists(select from public.chat_current_call(f.web_b)), 'Legacy PCM client received WebRTC session';
  perform set_config('request.jwt.claim.sub',f.outsider::text,true);
  assert not exists(select from public.chat_rtc_current(f.ios_a));
  denied:=false;
  begin perform public.chat_rtc_update(id1,f.ios_a,'accept'); exception when raise_exception then denied:=true; end;
  assert denied, 'Outsider accepted another call';

  perform set_config('request.jwt.claim.sub',f.a::text,true);
  select * into strict peer from public.chat_rtc_current(f.ios_a);
  assert peer.incoming and peer.kind='video' and peer.remote_sdp is null;
  denied:=false;
  begin perform public.chat_call_update(id1,f.ios_a,'accept'); exception when raise_exception then denied:=true; end;
  assert denied, 'Legacy acceptance bypassed device constraints';
  perform public.chat_rtc_update(id1,f.ios_a,'accept');
  assert jsonb_array_length(public.chat_rtc_ice(id1,f.ios_a))>0;

  perform set_config('request.jwt.claim.sub',f.b::text,true);
  perform public.chat_rtc_update(id1,f.web_b,'offer',offer);
  denied:=false;
  begin perform public.chat_rtc_update(id1,f.web_b,'answer',answer); exception when raise_exception then denied:=true; end;
  assert denied, 'Caller answered its own offer';
  perform set_config('request.jwt.claim.sub',f.a::text,true);
  assert (select remote_sdp=offer from public.chat_rtc_current(f.ios_a));
  perform public.chat_rtc_update(id1,f.ios_a,'answer',answer);
  perform set_config('request.jwt.claim.sub',f.b::text,true);
  assert (select remote_sdp=answer from public.chat_rtc_current(f.web_b));
  perform public.chat_rtc_update(id1,f.web_b,'end');
  assert not exists(select from public.chat_rtc_current(f.web_b));

  perform public.chat_rtc_presence(f.ios_b,'ios',true);
  perform set_config('request.jwt.claim.sub',f.a::text,true);
  assert public.chat_rtc_start(f.thread,f.ios_a,id2,'audio')=id2;
  perform set_config('request.jwt.claim.sub',f.b::text,true);
  assert not exists(select from public.chat_rtc_current(f.web_b)), 'Web tab received app-only call';
  denied:=false;
  begin perform public.chat_rtc_update(id2,f.web_b,'accept'); exception when raise_exception then denied:=true; end;
  assert denied;
  perform public.chat_rtc_update(id2,f.ios_b,'accept');
  perform public.chat_direct_block(f.thread,true);
  assert not exists(select from public.chat_rtc_current(f.ios_b)), 'Blocked contact retained media access';
end $$;
rollback;
