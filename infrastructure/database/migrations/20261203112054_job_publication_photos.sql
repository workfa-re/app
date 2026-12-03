-- Photos belong to their job and inherit its read access, including for drafts.
create table public.job_photos (
    id uuid primary key default gen_random_uuid(),
    job_id uuid not null references public.jobs(id) on delete cascade,
    position smallint not null check (position between 1 and 3),
    jpeg bytea not null check (octet_length(jpeg) between 4 and 196608 and substring(jpeg,1,3)=decode('ffd8ff','hex')),
    unique(job_id,position)
);
alter table public.job_photos enable row level security;
revoke all on public.job_photos from public,anon,authenticated;
grant select on public.job_photos to authenticated;
create policy job_photo_read on public.job_photos for select to authenticated
using (exists(select from public.jobs j where j.id=job_id));
alter table public.jobs add column photo_ids uuid[] not null default '{}' check(cardinality(photo_ids)<=3);
alter table public.jobs add column preview_image_url text generated always as (
    '/api/jobs/photos/' || (photo_ids[1])::text
) stored;

create schema if not exists job_media_private;
revoke all on schema job_media_private from public,anon;
grant usage on schema job_media_private to authenticated;
create function job_media_private.attach_initial(p_job uuid,p_photos text[]) returns void
language plpgsql security definer set search_path='' as $$
declare ids uuid[];
begin
    if auth.uid() is null or p_photos is null or cardinality(p_photos) not between 1 and 3
        or exists(select from unnest(p_photos) image where image is null or length(image) not between 8 and 262144) then
        raise exception 'Ungültige Bildauswahl.';
    end if;
    perform 1 from public.jobs where id=p_job and posted_by=auth.uid() and cardinality(photo_ids)=0 for update;
    if not found then raise exception 'Fotos nicht verfügbar.'; end if;
    with added as (
        insert into public.job_photos(job_id,position,jpeg)
        select p_job,idx::smallint,decode(image,'base64') from unnest(p_photos) with ordinality as input(image,idx)
        returning id,position
    ) select array_agg(id order by position) into ids from added;
    update public.jobs set photo_ids=ids where id=p_job and posted_by=auth.uid();
    if not found then raise exception 'Jobfotos konnten nicht gespeichert werden.'; end if;
end $$;
revoke all on function job_media_private.attach_initial(uuid,text[]) from public,anon;
grant execute on function job_media_private.attach_initial(uuid,text[]) to authenticated;

create function public.create_job_with_photos(p_fields jsonb,p_photos text[]) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare outcome jsonb; job uuid;
begin
    if auth.uid() is null or cardinality(p_photos) not between 1 and 3 or p_photos is null or exists(
        select from unnest(p_photos) image where image is null or length(image) not between 8 and 262144
    ) then raise exception 'Bitte wähle bis zu drei Jobfotos.'; end if;
    outcome:=public.create_job_v2((p_fields->>'p_market_id')::uuid,p_fields->>'p_title',p_fields->>'p_description',
      (p_fields->>'p_wage')::numeric,p_fields->>'p_category',p_fields->>'p_payment_type',(p_fields->>'p_status')::public.job_status,
      p_fields->>'p_address_reveal_policy',p_fields->>'p_public_location_label',(p_fields->>'p_public_lat')::float8,
      (p_fields->>'p_public_lng')::float8,p_fields->>'p_reach',p_fields->>'p_job_kind',p_fields->>'p_recurrence_rule',
      (p_fields->>'p_continuity_preferred')::boolean,p_fields->>'p_address_full',(p_fields->>'p_private_lat')::float8,
      (p_fields->>'p_private_lng')::float8,p_fields->>'p_notes');
    if not coalesce((outcome->>'ok')::boolean,false) then return outcome; end if;
    job:=(outcome->>'job_id')::uuid;
    perform job_media_private.attach_initial(job,p_photos);
    return jsonb_set(outcome, '{job}', (select to_jsonb(j) from public.jobs j where j.id=job));
end $$;

create function public.read_job_photo(p_photo uuid) returns text language sql stable security invoker set search_path='' as $$
    select encode(jpeg,'base64') from public.job_photos where id=p_photo;
$$;
revoke all on function public.create_job_with_photos(jsonb,text[]),public.read_job_photo(uuid) from public,anon;
grant execute on function public.create_job_with_photos(jsonb,text[]),public.read_job_photo(uuid) to authenticated;
