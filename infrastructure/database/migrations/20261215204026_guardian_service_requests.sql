-- Separate a minor's job applications, a single family spending limit and payment.
-- No effect on get_guardian_application_access, reservations, jobs or payouts.
set local lock_timeout = '4s';

create table guardian_private.service_requests (
    id uuid primary key default gen_random_uuid(),
    relationship_id uuid not null references public.guardian_relationships(id) on delete cascade,
    consent_id uuid not null references public.guardian_consents(id) on delete cascade,
    child_id uuid not null references auth.users(id) on delete cascade,
    guardian_id uuid not null references auth.users(id) on delete cascade,
    subject text not null check (ops_private.subject_ok(subject)),
    school_year smallint not null check (school_year between 1 and 13),
    limit_cents integer not null check (limit_cents between 50 and 100000),
    created_at timestamptz not null default now(),
    expires_at timestamptz not null default (now() + interval '7 days'),
    status text not null default 'pending' check (status in ('pending','approved','declined','cancelled','revoked')),
    decided_at timestamptz,
    mail_attempt_at timestamptz not null default now(),
    mail_attempts smallint not null default 1,
    notified_at timestamptz,
    check (child_id <> guardian_id and (status = 'pending') = (decided_at is null))
);
alter table guardian_private.service_requests enable row level security;
revoke all on guardian_private.service_requests from public, anon, authenticated, service_role;
create index guardian_requests_history on guardian_private.service_requests(relationship_id,consent_id,created_at desc);
create index guardian_requests_child on guardian_private.service_requests(child_id,created_at desc);
create index guardian_requests_parent on guardian_private.service_requests(guardian_id,created_at desc);
create index guardian_requests_consent on guardian_private.service_requests(consent_id);

-- Only the server can call this function. p_actor comes from auth.getUser().
-- Never return a mailbox through an authenticated client RPC.
create function guardian_private.family_requests(p_actor uuid,p_link uuid,p_action text,p_input jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
    rel public.guardian_relationships%rowtype;
    consent uuid;
    item guardian_private.service_requests%rowtype;
    parent_mail text;
    child_mail text;
    recipient text;
    history jsonb;
    is_child boolean;
    unavailable constant jsonb := '{"error":"unavailable"}'::jsonb;
begin
    -- An opaque reference can prefill two public offer fields. It conveys no
    -- permission to publish, no child identity and no payment authority.
    if p_action='prepare' then
        select relationship_id into p_link from guardian_private.service_requests
          where id=(p_input->>'id')::uuid and guardian_id=p_actor and status='approved';
    end if;
    if p_actor is null or p_link is null or p_action is null or p_input is null then return unavailable; end if;
    select r.* into rel from public.guardian_relationships r
        where r.id=p_link and r.status='active' and p_actor in (r.child_id,r.guardian_id)
          and r.child_id<>r.guardian_id for update;
    if not found or not guardian_private.adult_eligible(rel.guardian_id)
        or not guardian_private.in_scope(rel.child_id) or not guardian_private.in_scope(rel.guardian_id)
        then return unavailable; end if;
    is_child := p_actor=rel.child_id;
    -- Serialize submissions across multiple guardians of the same child.
    if p_action='create' then perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(rel.child_id::text, 73)); end if;
    select c.id,g.email,u.email into consent,parent_mail,child_mail
      from public.guardian_consents c
      join public.profiles p on p.id=c.child_id
      join auth.users u on u.id=p.id and u.deleted_at is null and u.email_confirmed_at is not null
      join auth.users g on g.id=c.linked_guardian_id and g.deleted_at is null and g.email_confirmed_at is not null
      where c.child_id=rel.child_id and c.linked_guardian_id=rel.guardian_id
        and p.account_type='job_seeker' and p.birthdate<=(guardian_private.today()-interval '14 years')::date
        and p.birthdate>(guardian_private.today()-interval '18 years')::date
        and c.status='approved' and c.revoked_at is null and c.email_verified_at is not null
        and c.consent_scope='workfare_minor_jobs' and c.declaration_version='workfare-guardian-2026-10-24-v1'
        and c.signature_method='authenticated_email'
        and c.affirmations @> '{"accepted":true,"adult_confirmed":true,"legal_authority":true}'::jsonb
      order by c.approved_at desc,c.id desc limit 1 for share of c;
    if not found or nullif(parent_mail,'') is null or nullif(child_mail,'') is null then return unavailable; end if;

    if p_action='create' and is_child then
        if not ops_private.subject_ok(p_input->>'subject') or (p_input->>'year')::int not between 1 and 13
            or (p_input->>'cents')::int not between 50 and 100000 then return unavailable; end if;
        if exists(select from guardian_private.service_requests s
          where s.relationship_id=rel.id and s.consent_id=consent and s.subject=p_input->>'subject'
            and s.status in ('pending','approved') and s.expires_at>now())
          then return '{"error":"duplicate"}'::jsonb; end if;
        if (select count(*) from guardian_private.service_requests where child_id=rel.child_id
          and created_at>now()-interval '24 hours')>=5 then return '{"error":"limit"}'::jsonb; end if;
        insert into guardian_private.service_requests(relationship_id,consent_id,child_id,guardian_id,subject,school_year,limit_cents)
            values(rel.id,consent,rel.child_id,rel.guardian_id,p_input->>'subject',(p_input->>'year')::int,(p_input->>'cents')::int)
            returning * into item;
        recipient:=parent_mail;
    elsif p_action<>'list' then
        select * into item from guardian_private.service_requests s where s.id=(p_input->>'id')::uuid
          and s.relationship_id=rel.id and s.consent_id=consent and s.child_id=rel.child_id and s.guardian_id=rel.guardian_id
          and s.expires_at>now() for update;
        if not found then return unavailable; end if;
        if p_action='prepare' and not is_child and item.status='approved' then
            return jsonb_build_object('subject',item.subject,'level',item.school_year,'cents',item.limit_cents);
        elsif p_action='mailed' and item.status=p_input->>'status' then
            update guardian_private.service_requests set notified_at=now() where id=item.id;
            return '{"ok":true}'::jsonb;
        elsif p_action='resend' and item.notified_at is null and is_child=(item.status in ('pending','cancelled')) then
            if item.mail_attempts>=4 or item.mail_attempt_at>now()-interval '1 minute' then return '{"error":"retry"}'::jsonb; end if;
            update guardian_private.service_requests set mail_attempts=mail_attempts+1,mail_attempt_at=now() where id=item.id;
        elsif (item.status='pending' and ((is_child and p_action='cancel') or (not is_child and p_action in ('approve','decline'))))
            or (item.status='approved' and not is_child and p_action='revoke') then
            update guardian_private.service_requests set status=case p_action when 'approve' then 'approved'
                when 'decline' then 'declined' when 'revoke' then 'revoked' else 'cancelled' end,
                decided_at=now(), notified_at=null,mail_attempts=1,mail_attempt_at=now()
                where id=item.id returning * into item;
        else return '{"error":"changed"}'::jsonb; end if;
        recipient:=case when is_child then parent_mail else child_mail end;
    end if;
    select coalesce(jsonb_agg(row_data order by active desc,created_at desc),'[]'::jsonb) into history from (
        select jsonb_build_object('id',s.id,'subject',s.subject,'year',s.school_year,'cents',s.limit_cents,
            'status',case when s.expires_at<=now() and s.status in ('pending','approved') then 'expired' else s.status end,
            'expires',s.expires_at,'created',s.created_at,'decided',s.decided_at,
            'resend',s.notified_at is null and s.mail_attempts<4 and s.expires_at>now()
                 and is_child=(s.status in ('pending','cancelled'))) row_data,
            s.status in ('pending','approved') and s.expires_at>now() active,s.created_at
          from guardian_private.service_requests s where s.relationship_id=rel.id and s.consent_id=consent
            and s.child_id=rel.child_id and s.guardian_id=rel.guardian_id
          order by active desc,s.created_at desc limit 32
    ) recent;
    return jsonb_build_object('items',history,'child',is_child,'recipient',recipient,'changed',item.id);
end $$;

create function public.guardian_family_requests(p_actor uuid,p_link uuid,p_action text,p_input jsonb)
returns jsonb language sql security invoker set search_path='' as $$
    select guardian_private.family_requests(p_actor,p_link,p_action,p_input);
$$;
revoke all on function guardian_private.family_requests(uuid,uuid,text,jsonb), public.guardian_family_requests(uuid,uuid,text,jsonb)
    from public,anon,authenticated;
grant execute on function guardian_private.family_requests(uuid,uuid,text,jsonb), public.guardian_family_requests(uuid,uuid,text,jsonb) to service_role;

-- Street-level distance only, never a house number. The same profile guards as
-- the original onboarding run in this transaction even if the client retries.
create function public.complete_youth_onboarding(p_full_name text,p_birthdate date,p_city text,p_market_id uuid,
    p_street text,p_zip text,p_lat numeric,p_lng numeric)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare completed jsonb;
begin
    if auth.uid() is null or p_market_id is null or p_street is null or length(btrim(p_street)) not between 2 and 120
      or p_street ~ '[[:cntrl:]]|[0-9][a-zA-Z]?\s*$' or p_zip !~ '^[0-9]{5}$'
      or p_lat is null or p_lng is null or p_lat not between 47 and 56 or p_lng not between 5 and 16
      or not exists(select from public.regions_live r where r.id=p_market_id and r.is_live
        and lower(r.city)=lower(btrim(p_city)) and (nullif(r.postal_code,'') is null or r.postal_code=p_zip))
    then return '{"ok":false,"error":"invalid_street"}'::jsonb; end if;
    completed:=public.complete_profile_onboarding(p_full_name,p_birthdate,p_city,p_market_id,
      'job_seeker'::public.account_type,null,null,null,null);
    if not coalesce((completed->>'ok')::boolean,false) then
      if completed->>'error'='profile_already_complete' and exists(
        select from public.profiles where id=auth.uid() and account_type='job_seeker'
        and full_name=btrim(p_full_name) and birthdate=p_birthdate and market_id=p_market_id
        and street=btrim(p_street) and zip is not distinct from p_zip and lat=p_lat::double precision and lng=p_lng::double precision)
      then return '{"ok":true,"unchanged":true}'::jsonb; end if;
      return completed;
    end if;
    update public.profiles set street=btrim(p_street),house_number=null,zip=p_zip,lat=p_lat,lng=p_lng
      where id=auth.uid() and account_type='job_seeker' and market_id=p_market_id;
    if not found then raise exception 'Street could not be saved'; end if;
    return completed;
end $$;
revoke all on function public.complete_youth_onboarding(text,date,text,uuid,text,text,numeric,numeric) from public,anon,service_role;
grant execute on function public.complete_youth_onboarding(text,date,text,uuid,text,text,numeric,numeric) to authenticated;
notify pgrst,'reload schema';
