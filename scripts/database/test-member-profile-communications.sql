-- Disposable release database after remove_seeker_availability.
begin;
set local plpgsql.check_asserts=on;
create temporary table profile_test as select gen_random_uuid() child,gen_random_uuid() guardian,gen_random_uuid() outsider,
  gen_random_uuid() thread, null::text avatar,null::uuid message;
grant select,update on profile_test to authenticated;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
  select id,id::text||'@member.invalid',now(),'{}' from profile_test cross join lateral (values(child),(guardian),(outsider)) people(id);
update public.profiles set full_name='Mara',city='Rheinbach',birthdate=(current_date-interval '16 years')::date,account_type='job_seeker' where id=(select child from profile_test);
update public.profiles set full_name='Miriam',birthdate=(current_date-interval '40 years')::date,provider_kind='private',account_type='job_provider' where id=(select guardian from profile_test);
insert into public.guardian_relationships(child_id,guardian_id,status) select child,guardian,'active' from profile_test;
insert into public.chat_direct_threads(id,person_a,person_b) select thread,least(child,guardian),greatest(child,guardian) from profile_test;
set local role authenticated;
do $$ declare f record; url text; sent jsonb; blocked boolean:=false;begin
  select * into f from profile_test;
  perform set_config('request.jwt.claim.sub',f.child::text,true);
  url:=public.set_member_portrait(f.child,null,'/9j/4AAQ/9k=');
  assert url like '/api/profile/avatar/%.jpg';
  update profile_test set avatar=url;
  begin perform public.set_member_portrait(f.guardian,null,'/9j/4AAQ/9k='); exception when insufficient_privilege then blocked:=true;end;
  assert blocked,'Cannot edit another member';
  blocked:=false;
  begin perform public.set_member_portrait(f.child,null,null); exception when serialization_failure then blocked:=true;end;
  assert blocked,'Cannot replace a newer image';
  update public.profiles set bio='Über mich',skills='Mathe, Technik',interests='Sport' where id=f.child;
  assert (select bio='Über mich' and skills='Mathe, Technik' and interests='Sport' and availability_note is null from public.profiles where id=f.child);
  begin
    update public.profiles set availability_note='Mittwochs' where id=f.child;
    raise exception 'Seeker availability must be rejected';
  exception when check_violation then
    assert sqlerrm like '%profiles_seeker_no_availability%';
  end;
  assert (select profile_id=f.guardian and relationship='guardian' and name='Miriam' from public.my_family_members());
  sent:=public.chat_direct_send(f.thread,gen_random_uuid(),'Vertraulicher Inhalt');
  update profile_test set message=(sent#>>'{message,id}')::uuid;
  perform set_config('request.jwt.claim.sub',f.guardian::text,true);
  update public.profiles set availability_note='Dienstags' where id=f.guardian;
  assert (select availability_note='Dienstags' from public.profiles where id=f.guardian);
  assert (select profile_id=f.child and relationship='child' from public.my_family_members());
  perform set_config('request.jwt.claim.sub',f.outsider::text,true);
  assert not exists(select from public.my_family_members()),'Family relations must remain private';
end $$;
reset role;
do $$ declare f record; notice public.notifications; p jsonb; portrait uuid;begin
  select * into f from profile_test;
  portrait:=replace(split_part(f.avatar,'/',5),'.jpg','')::uuid;
  select * into strict notice from public.notifications where data->>'message_id'=f.message::text and user_id=f.guardian;
  p:=notification_private.apns_payload(notice,'private');
  assert not (p ? 'communication') and p#>'{aps,mutable-content}' is null and p::text not like '%'||portrait::text||'%';
  p:=notification_private.apns_payload(notice,'sender');
  assert p#>>'{communication,portrait}'=portrait::text and p#>>'{communication,sender}'=f.child::text and p#>>'{communication,preview}'='sender';
  assert p#>>'{aps,mutable-content}'='1' and p#>>'{aps,alert,body}'='Du hast eine neue Nachricht.';
  p:=notification_private.apns_payload(notice,'full');
  assert p#>>'{aps,alert,body}'='Vertraulicher Inhalt';
  update public.profiles set avatar_url='https://extern.invalid/pixel' where id=f.child;
  p:=notification_private.apns_payload(notice,'full');
  assert not ((p->'communication') ? 'portrait') and p::text not like '%extern.invalid%';
  notice.read_at:=now();
  assert notification_private.apns_payload(notice,'full') is null;
  assert not has_function_privilege('authenticated','notification_private.apns_base_payload(public.notifications,text)','execute');
  assert not has_function_privilege('anon','public.my_family_members()','execute');
end $$;
rollback;
