-- Exercise the ordinary authenticated publication paths against an isolated release database.
begin;
set local plpgsql.check_asserts=on;
create temporary table photo_test_accounts as
  select gen_random_uuid() provider, gen_random_uuid() seeker, gen_random_uuid() outsider;
grant select on photo_test_accounts to authenticated;
insert into auth.users(id,email,email_confirmed_at,raw_user_meta_data)
  select id,id::text || '@jobphoto.invalid',now(),'{}'
  from photo_test_accounts f cross join lateral (values(f.provider),(f.seeker),(f.outsider)) people(id);
update public.profiles set account_type='job_provider', provider_kind='private', street='Testweg',
  house_number='1', zip='53359', lat=50.62, lng=6.95, provider_verification_status='verified',
  provider_verified_at=now(), full_name='Fotoanbieter', city='Rheinbach', birthdate=(current_date-interval '40 years')::date
  where id=(select provider from photo_test_accounts);
update public.profiles set account_type='job_seeker', birthdate=(current_date-interval '20 years')::date
  where id in (select seeker from photo_test_accounts union select outsider from photo_test_accounts);
create temporary table photo_test_jobs (name text primary key, job uuid, photos uuid[]);
grant select,insert on photo_test_jobs to authenticated;
set local role authenticated;

do $$
declare
  f record;
  receipt jsonb;
  ids uuid[];
  offer_id uuid;
  num integer;
  offer_title text;
  image_a text:='/9j/4AAQ/9k=';
  image_b text:='/9j/4AAR/9k=';
  image_c text:='/9j/4AAS/9k=';
  image_set text[];
  fields jsonb:=jsonb_build_object('p_title','Fototest mit Bildern', 'p_description','Ein Beet im Garten pflegen.',
    'p_wage',15,'p_category','garden','p_status','open','p_payment_type','hourly','p_address_reveal_policy','after_accept',
    'p_public_location_label','Rheinbach','p_reach','extended','p_job_kind','one_time','p_continuity_preferred',false);
  denied boolean;
begin
  select * into f from photo_test_accounts;
  perform set_config('request.jwt.claim.sub', f.provider::text,true);
  assert not has_table_privilege('authenticated','public.job_photos','insert');
  assert not has_table_privilege('authenticated','public.job_photos','update');
  assert not has_table_privilege('authenticated','public.job_photos','delete');
  assert not has_column_privilege('authenticated','public.jobs','photo_ids','update');

  foreach num in array array[0,1,3] loop
    offer_title:='Fototest Veröffentlichung '||num;
    image_set:=(array[image_a,image_b,image_c])[1:num];
    if num=0 then
      receipt:=public.create_job_v2(null,offer_title,'Ein Beet im Garten pflegen.',15,'garden',p_reach=>'extended');
    else
      receipt:=public.create_job_with_photos(fields||jsonb_build_object('p_title',offer_title),image_set);
    end if;
    assert coalesce((receipt->>'ok')::boolean,false),receipt::text;
    offer_id:=(receipt->>'job_id')::uuid;
    select j.photo_ids into strict ids from public.jobs j where j.id=offer_id and j.posted_by=f.provider and j.status='open';
    assert cardinality(ids)=num and cardinality(ids)=jsonb_array_length(receipt->'job'->'photo_ids');
    assert (receipt->'job'->>'preview_image_url') is not distinct from ('/api/jobs/photos/'||ids[1]::text);
    if num>0 then
      assert (select array_agg(public.read_job_photo(ids[n]) order by n)=image_set from generate_subscripts(ids,1) n);
    end if;
    insert into photo_test_jobs values(num::text,offer_id,ids);
  end loop;

  receipt:=public.create_job_with_photos(fields||'{"p_title":"Geheimer Entwurf","p_status":"draft"}'::jsonb,array[image_b]);
  assert coalesce((receipt->>'ok')::boolean,false),receipt::text;
  offer_id:=(receipt->>'job_id')::uuid;
  select j.photo_ids into strict ids from public.jobs j where j.id=offer_id;
  assert public.read_job_photo(ids[1])=image_b;
  insert into photo_test_jobs values('draft',offer_id,ids);

  -- Invalid second image must undo the offer, private address and first image in the same statement.
  denied:=false;
  begin
    perform public.create_job_with_photos(fields||'{"p_title":"Rollback Testjob","p_address_full":"Testweg 1"}'::jsonb,array[image_a,'QUJDREVG']);
  exception when check_violation then denied:=true; end;
  assert denied and not exists(select from public.jobs where posted_by=f.provider and title='Rollback Testjob');
  denied:=false;
  begin perform public.create_job_with_photos(fields,array[image_a,image_b,image_c,image_a]);
  exception when raise_exception then denied:=true; end;
  assert denied;
  denied:=false;
  begin perform job_media_private.attach_initial(offer_id,array[image_a]);
  exception when raise_exception then denied:=true; end;
  assert denied,'images on an existing gallery must not be overwritten';
  perform set_config('request.jwt.claim.sub',f.seeker::text,true);
  assert (select public.read_job_photo(photos[3])=image_c from photo_test_jobs where name='3');
  assert (select public.read_job_photo(photos[1]) is null from photo_test_jobs where name='draft');
  assert not exists(select from public.job_photos p where p.job_id=offer_id);
  receipt:=public.create_job_with_photos(fields,array[image_a]);
  assert not coalesce((receipt->>'ok')::boolean,false),'seeker cannot publish jobs with photos';
  select t.job into offer_id from photo_test_jobs t where name='0';
  denied:=false;
  begin perform job_media_private.attach_initial(offer_id,array[image_a]);
  exception when raise_exception then denied:=true; end;
  assert denied,'another user must not add photos to a visible offer';
end $$;

reset role;
do $$
declare draft_id uuid; photo_id uuid;
begin
  select job,photos[1] into draft_id,photo_id from photo_test_jobs where name='draft';
  assert (select count(*)=5 from public.job_photos p join public.jobs j on j.id=p.job_id where posted_by=(select provider from photo_test_accounts));
  assert not exists(select from public.job_private_details where address_full='Testweg 1' and job_id not in (select job from photo_test_jobs));
  delete from public.jobs where id=draft_id;
  assert not exists(select from public.job_photos where id=photo_id),'photo must be deleted along with the job';
end $$;
set local role anon;
do $$ begin
  assert not has_function_privilege(current_user,'public.read_job_photo(uuid)','execute');
  assert not has_function_privilege(current_user,'public.create_job_with_photos(jsonb,text[])','execute');
  assert not has_table_privilege(current_user,'public.job_photos','select');
  assert not has_schema_privilege(current_user,'job_media_private','usage');
end $$;
rollback;
