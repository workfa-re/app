-- The same column still holds private notes for providers. Keep this cleanup
-- and the constraint atomic, including when run by the local demo installer.
do $migration$
begin
  perform set_config('lock_timeout', '3s', true);

  alter table public.profiles
    add constraint profiles_seeker_no_availability
    check (account_type is distinct from 'job_seeker'::public.account_type
           or availability_note is null) not valid;

  update public.profiles
     set availability_note = null
   where account_type = 'job_seeker'::public.account_type
     and availability_note is not null;

  alter table public.profiles validate constraint profiles_seeker_no_availability;
end
$migration$;
